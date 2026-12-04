import { listEntries } from '@/api/local-service'
import {
  loadRoutePackages,
  loadRoutePlans,
  saveRoutePackage,
  saveRoutePlan,
  saveRows,
} from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  changedPoints,
  makeRoutePackage,
  pointDirection,
  pointSnapshot,
  verifyRoutePackage,
} from '@/domain/route-package'
import type { PackageChange, RoutePackage, RoutePlan } from '@/domain/route-package'

export type DepartureState = '待提交' | '待重核' | '已允许' | '已按旧包出发' | '已回访'

export type DepartureRecord = {
  packageId: string
  version: number
  planRevision: number
  pointRef: string
  pointName: string
  coordinate: string
  direction: string
  state: DepartureState
  requestedAt: string
  decidedAt?: string
  changes?: PackageChange[]
}

export type ArrivalRecord = {
  packageId: string
  version: number
  planRevision: number
  pointRef: string
  pointName: string
  coordinate: string
  /** 当时采用的行进方向，回访完成后按原始包查得出来。 */
  direction: string
  /** 到达该点的方向（起点没有），用于回查当时的起终方向。 */
  arriveDirection?: string
  /** 离开该点走向下一点的方向（末点没有）。 */
  departDirection?: string
  arrivedAt: string
}

export type DepartureResult = {
  ok: boolean
  state: '已允许' | '待重核'
  message: string
  changes: PackageChange[]
  /** 原始选择：旧包的坐标与方向，提交后照原样保留。 */
  original: { pointRef: string; coordinate: string; direction: string }
}

function now(): string {
  return new Date().toISOString()
}

export function listRoutePackages(): RoutePackage[] {
  return loadRoutePackages()
}

export function currentPlan(routeNo = 'R4'): RoutePlan {
  const plan = loadRoutePlans()[routeNo]
  if (!plan) throw new Error(`没有 ${routeNo} 的路线计划`)
  return plan
}

/**
 * 重新发出整条路线的新包：版本号 +1，点位、坐标、路段、方向全部来自当前同一次路线。
 */
export function issueNewPackage(routeNo = 'R4'): RoutePackage {
  const plan = currentPlan(routeNo)
  const existing = loadRoutePackages().filter((pkg) => pkg.routeNo === routeNo)
  const version = Math.max(0, ...existing.map((pkg) => pkg.version)) + 1
  const pkg = makeRoutePackage(plan, {
    packageId: `${routeNo}-PKG-${now().slice(0, 10).replace(/-/g, '')}-${String(version).padStart(2, '0')}`,
    version,
    issuedAt: now(),
  })
  saveRoutePackage(pkg)
  return pkg
}

// ---- 采样点位上的复访登记 ----

export function refOf(row: EntryRow): string {
  const meta = row.meta ?? {}
  return String(meta.ref ?? row['点位编号'] ?? '')
}

export function routeLocations(routeNo = 'R4'): EntryRow[] {
  const result = listEntries('location').items
  return result.filter((row) => String((row.meta ?? {}).routeNo ?? '') === routeNo)
}

/** 同名的两个点必须按点位标识各登记各的，名字相同不能合。 */
export function findLocationByRef(ref: string, routeNo = 'R4'): EntryRow | undefined {
  return routeLocations(routeNo).find((row) => refOf(row) === ref)
}

export type DepartureSelection = {
  packageId: string
  pointRef: string
  pointName: string
  coordinate: string
  direction: string
}

/** 按旧包上的标识挑选点位，返回的是包上那个点的方向和坐标。 */
export function selectFromPackage(pkg: RoutePackage, pointRef: string): DepartureSelection {
  const point = pointSnapshot(pkg, pointRef)
  if (!point) throw new Error(`路线包里没有点位标识 ${pointRef}`)
  return {
    packageId: pkg.packageId,
    pointRef: point.ref,
    pointName: point.name,
    coordinate: point.coordinate,
    direction: pointDirection(point),
  }
}

export type SyncCheck = {
  ok: boolean
  routeNo: string
  packageId: string
  stale: boolean
  changes: PackageChange[]
  message: string
}

/**
 * 点位更新与领取旧包的出发申请并发时，只有整条路线完整且与当前路线一致才准用。
 * 请求包里只要有一个点不是当前坐标，就判为过期，列出具体要换的坐标。
 */
export function checkAgainstCurrent(pkg: RoutePackage): SyncCheck {
  const verified = verifyRoutePackage(pkg)
  if (!verified.ok) {
    return {
      ok: false,
      routeNo: pkg?.routeNo ?? '',
      packageId: pkg?.packageId ?? '',
      stale: true,
      changes: [],
      message: verified.message,
    }
  }
  const plan = loadRoutePlans()[pkg.routeNo]
  if (!plan) {
    return {
      ok: false,
      routeNo: pkg.routeNo,
      packageId: pkg.packageId,
      stale: true,
      changes: [],
      message: `当前没有 ${pkg.routeNo} 的完整路线`,
    }
  }
  const current = makeRoutePackage(plan, {
    packageId: pkg.packageId,
    version: pkg.version,
    issuedAt: pkg.issuedAt,
  })
  const changes = changedPoints(pkg, current)
  if (changes.length) {
    return {
      ok: false,
      routeNo: pkg.routeNo,
      packageId: pkg.packageId,
      stale: true,
      changes,
      message: `路线已更新，需换用完整路线。待换坐标：${changes
        .map((item) => `${item.ref} ${item.name} ${item.oldCoordinate} → ${item.newCoordinate}`)
        .join('；')}`,
    }
  }
  return { ok: true, routeNo: pkg.routeNo, packageId: pkg.packageId, stale: false, changes: [], message: '整条路线一致，准予出发' }
}

function updateLocation(ref: string, patch: Partial<EntryRow>, routeNo = 'R4'): void {
  const all = listEntries('location').items
  const target = all.find((row) => refOf(row) === ref && String((row.meta ?? {}).routeNo ?? '') === routeNo)
  if (!target) throw new Error(`没有点位标识 ${ref}`)
  // 按数组下标就地替换，同名的另一个点保持原位；只认点标识，不按名字匹配。
  const index = all.indexOf(target)
  const next = [...all]
  next[index] = { ...target, ...patch }
  saveRows('location', next)
}

function nextDepartureId(row: EntryRow): number {
  const list = departuresOf(row)
  return Math.max(0, ...list.map((item) => item.id)) + 1
}

function appendDeparture(ref: string, record: DepartureRecord, routeNo = 'R4'): DepartureRecord & { id: number } {
  const row = findLocationByRef(ref, routeNo)
  if (!row) throw new Error(`没有点位标识 ${ref}`)
  const id = nextDepartureId(row)
  const stored = { ...record, id }
  const meta = { ...(row.meta ?? {}) }
  meta.departures = [...(((meta.departures ?? []) as DepartureRecord[]).map((item) => item)), stored]
  updateLocation(ref, { meta, pending: true }, routeNo)
  return stored
}

function patchDeparture(ref: string, id: number, patch: Partial<DepartureRecord>, routeNo = 'R4'): void {
  const row = findLocationByRef(ref, routeNo)
  if (!row) throw new Error(`没有点位标识 ${ref}`)
  const meta = { ...(row.meta ?? {}) }
  meta.departures = ((meta.departures ?? []) as (DepartureRecord & { id: number })[]).map((item) =>
    item.id === id ? { ...item, ...patch } : item,
  )
  updateLocation(ref, { meta }, routeNo)
}

/**
 * 提交出发申请。旧包上的点也照常收下：
 * 整条路线与当前一致就回「已允许」；不一致就回「待重核」并列出要换的坐标。
 * 无论哪种结果，原选择（旧方向、旧坐标）都保留在申请里。
 */
export function submitDeparture(selection: DepartureSelection, routeNo = 'R4'): DepartureResult & { requestId: number } {
  const pkg = loadRoutePackages().find((item) => item.packageId === selection.packageId)
  if (!pkg) throw new Error(`找不到路线包 ${selection.packageId}`)
  const check = checkAgainstCurrent(pkg)
  const state: DepartureRecord['state'] = check.ok ? '已允许' : '待重核'
  const record: DepartureRecord = {
    packageId: pkg.packageId,
    version: pkg.version,
    planRevision: pkg.planRevision,
    pointRef: selection.pointRef,
    pointName: selection.pointName,
    coordinate: selection.coordinate,
    direction: selection.direction,
    state,
    requestedAt: now(),
    ...(check.ok ? { decidedAt: now() } : { changes: check.stale ? check.changes : [] }),
  }
  const stored = appendDeparture(selection.pointRef, record, routeNo)
  const changes = check.stale ? check.changes : []
  const message = check.ok
    ? `已收到整包出发许可（包 ${pkg.packageId}），沿「${selection.direction}」出发`
    : `${check.message}；原选择已保留（${selection.pointRef} ${selection.coordinate}，方向「${selection.direction}」）`
  return {
    ok: check.ok,
    state,
    message,
    changes,
    original: { pointRef: selection.pointRef, coordinate: selection.coordinate, direction: selection.direction },
    requestId: stored.id,
  }
}

/** 重核通过后按新整包放行：只更新决定，原提交的出发请求内容不变。 */
export function approveDeparture(
  packageId: string,
  ref: string,
  requestId: number,
): Omit<DepartureResult, 'original'> & { requestId: number } {
  const pkg = loadRoutePackages().find((item) => item.packageId === packageId)
  if (!pkg) throw new Error(`找不到路线包 ${packageId}`)
  const check = checkAgainstCurrent(pkg)
  if (!check.ok) {
    return { ok: false, state: '待重核', message: check.message, changes: check.stale ? check.changes : [], requestId }
  }
  patchDeparture(ref, requestId, { state: '已允许', decidedAt: now(), changes: [] })
  return { ok: true, state: '已允许', message: `整包出发许可（包 ${packageId}）`, changes: [], requestId }
}

/**
 * 现场按重核结果改换坐标后，按当前整包重新登记，再放行。
 * 只换坐标和方向，点位标识与同名点不变。
 */
export function retryWithCurrent(
  packageId: string,
  ref: string,
  requestId: number,
  routeNo = 'R4',
): Omit<DepartureResult, 'original'> & { requestId: number } {
  const requested = loadRoutePackages().find((item) => item.packageId === packageId)
  if (!requested) throw new Error(`找不到路线包 ${packageId}`)
  // 只拿最新整包换坐标：不从旧包里挑一个点跟当前路线拼起来。
  const pkg = latestPackage(routeNo)
  if (!pkg) throw new Error(`还没有 ${routeNo} 的整包`)
  const point = pointSnapshot(pkg, ref)
  if (!point) throw new Error(`路线包里没有点位标识 ${ref}`)
  const check = checkAgainstCurrent(pkg)
  if (!check.ok) {
    return { ok: false, state: '待重核', message: check.message, changes: check.stale ? check.changes : [], requestId }
  }
  patchDeparture(ref, requestId, {
    state: '已允许',
    decidedAt: now(),
    coordinate: point.coordinate,
    direction: pointDirection(point),
    changes: [],
  })
  return {
    ok: true,
    state: '已允许',
    message: `已换用整包 ${pkg.packageId} 的坐标 ${point.coordinate}，沿「${pointDirection(point)}」出发`,
    changes: [],
    requestId,
  }
}

export type ArrivalResult = { ok: true; record: ArrivalRecord } | { ok: false; message: string }

/**
 * 按原始包到点确认。方向与坐标取原包上的内容，完成后落到点位历史里，
 * 之后凭包标识就能查出当时走的方向。
 */
export function confirmArrival(packageId: string, ref: string): ArrivalResult {
  const pkg = loadRoutePackages().find((item) => item.packageId === packageId)
  if (!pkg) return { ok: false, message: `找不到路线包 ${packageId}` }
  const point = pointSnapshot(pkg, ref)
  if (!point) return { ok: false, message: `路线包里没有点位标识 ${ref}` }
  const row = findLocationByRef(ref, pkg.routeNo)
  if (!row) return { ok: false, message: `采样点位没有点位标识 ${ref}` }
  const record: ArrivalRecord = {
    packageId: pkg.packageId,
    version: pkg.version,
    planRevision: pkg.planRevision,
    pointRef: point.ref,
    pointName: point.name,
    coordinate: point.coordinate,
    direction: pointDirection(point),
    ...(point.arriveDirection ? { arriveDirection: point.arriveDirection } : {}),
    ...(point.departDirection ? { departDirection: point.departDirection } : {}),
    arrivedAt: now(),
  }
  const meta = { ...(row.meta ?? {}) }
  meta.arrivals = [(((meta.arrivals ?? []) as ArrivalRecord[])), record].flat()
  meta.departures = ((meta.departures ?? []) as DepartureRecord[]).map((item) =>
    item.packageId === packageId && item.pointRef === ref ? { ...item, state: '已回访' as DepartureState } : item,
  )
  updateLocation(ref, { meta, pending: false }, pkg.routeNo)
  return { ok: true, record }
}

export function departuresOf(row: EntryRow): (DepartureRecord & { id: number })[] {
  return ((row.meta ?? {}).departures ?? []) as (DepartureRecord & { id: number })[]
}

export function arrivalsOf(row: EntryRow): ArrivalRecord[] {
  return ((row.meta ?? {}).arrivals ?? []) as ArrivalRecord[]
}

/** 已完成回访按原始包查：包标识 → 点 → 当时方向。 */
export function replayByPackage(packageId: string, ref?: string): ArrivalRecord[] {
  const rows = listEntries('location').items
  return rows
    .map((row) => arrivalsOf(row))
    .flat()
    .filter((item) => item.packageId === packageId && (!ref || item.pointRef === ref))
}

export function downloadsOfPackage(pkg: RoutePackage): { filename: string; content: string } {
  return {
    filename: `复访路线包-${pkg.routeNo}-v${pkg.version}-${pkg.packageId}.json`,
    content: JSON.stringify(pkg, null, 2),
  }
}

export function downloadRoutePackage(pkg: RoutePackage): void {
  const { filename, content } = downloadsOfPackage(pkg)
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

/** 现场带回来的旧包：先校验完整性，再用包标识去采样点位登记出发。 */
export function adoptPackage(pkg: RoutePackage): { ok: true; packageId: string } | { ok: false; message: string } {
  const verified = verifyRoutePackage(pkg)
  if (!verified.ok) return { ok: false, message: verified.message }
  const known = loadRoutePackages().find((item) => item.packageId === pkg.packageId)
  // 同一包标识不允许用不同内容覆盖：只保真保存发出时的快照。
  if (!known) saveRoutePackage(pkg)
  else if (JSON.stringify(known) !== JSON.stringify(pkg)) {
    return { ok: false, message: `包标识 ${pkg.packageId} 已存在且内容不同，不能替换` }
  }
  return { ok: true, packageId: pkg.packageId }
}

/** 按包标识取回本机保存的那份路线包。 */
export function packageById(packageId: string): RoutePackage | undefined {
  return loadRoutePackages().find((item) => item.packageId === packageId)
}

/** 当前版本最高的整包：换坐标时只认整包，不从旧包里挑点凑路线。 */
export function latestPackage(routeNo = 'R4'): RoutePackage | undefined {
  const all = loadRoutePackages().filter((pkg) => pkg.routeNo === routeNo)
  return all.sort((a, b) => b.version - a.version)[0]
}

/** 路线计划被更正：以点标识更新，同名的另一个点不受影响。 */
export function correctRoutePoint(ref: string, coordinate: string, routeNo = 'R4'): void {
  const plan = currentPlan(routeNo)
  const point = plan.points.find((item) => item.ref === ref)
  if (!point) throw new Error(`路线里没有点位标识 ${ref}`)
  const next: RoutePlan = {
    ...plan,
    revision: plan.revision + 1,
    updatedAt: now(),
    points: plan.points.map((item) =>
      item.ref === ref ? { ...item, coordinate, correctedAt: now() } : item,
    ),
  }
  saveRoutePlan(next)
  updateLocation(ref, { '经纬度值': coordinate }, routeNo)
}
