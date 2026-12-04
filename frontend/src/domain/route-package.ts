/**
 * 复访路线包：从一次「发出」的路线快照生成，包内的点、坐标、路段与方向
 * 全部来自同一次发出。包与包之间即使点位同名也按点位标识（ref）区分。
 */

export type RoutePoint = {
  /** 点位标识：同一条路线内唯一，同名点靠它区分，不能按名字合并。 */
  ref: string
  name: string
  coordinate: string
  altitude?: string
  order: number
  correctedAt?: string
}

export type RouteLeg = {
  from: string
  to: string
  /** 行进方向，例如「自西南向东北」。 */
  direction: string
  order: number
}

export type RoutePlan = {
  routeNo: string
  /** 每次点位或路段调整都会 +1，旧包据此判断是否过期。 */
  revision: number
  updatedAt: string
  points: RoutePoint[]
  legs: RouteLeg[]
}

export type RoutePointSnapshot = RoutePoint & {
  /** 经上一路段到达该点时的方向；首点为 undefined。 */
  arriveDirection?: string
  /** 从该点走向下一点的方向；末点为 undefined。 */
  departDirection?: string
}

export type RoutePackage = {
  kind: 'revisit-route-package'
  formatVersion: 1
  packageId: string
  routeNo: string
  version: number
  planRevision: number
  issuedAt: string
  points: RoutePointSnapshot[]
  legs: RouteLeg[]
  /** 供现场离线直接阅读的逐点摘要：点位标识、同名、坐标与行进方向。 */
  readable: string[]
  integrity: {
    pointCount: number
    legCount: number
    snapshotHash: string
  }
}

export type PackageChange = {
  ref: string
  name: string
  oldCoordinate: string
  newCoordinate: string
  /** 只有方向被更正时填这两项，坐标不变。 */
  oldDirection?: string
  newDirection?: string
}

type PackageDraft = Omit<RoutePackage, 'integrity' | 'kind' | 'formatVersion' | 'readable'>

function stablePayload(pkg: PackageDraft | RoutePackage): string {
  return JSON.stringify({
    packageId: pkg.packageId,
    routeNo: pkg.routeNo,
    version: pkg.version,
    planRevision: pkg.planRevision,
    issuedAt: pkg.issuedAt,
    points: pkg.points,
    legs: pkg.legs,
  })
}

/** 轻量校验和：用来发现包内点位/路段被替换成另一次发出的内容。 */
export function snapshotHash(pkg: PackageDraft | RoutePackage): string {
  const payload = stablePayload(pkg)
  let hash = 0x811c9dc5
  for (let index = 0; index < payload.length; index += 1) {
    hash ^= payload.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}-${payload.length}`
}

function directionsFor(points: RoutePoint[], legs: RouteLeg[]): RoutePointSnapshot[] {
  return points
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((point) => {
      const arrive = legs.find((leg) => leg.to === point.ref && leg.order === point.order - 1)
      const depart = legs.find((leg) => leg.from === point.ref && leg.order === point.order)
      return {
        ...point,
        ...(arrive ? { arriveDirection: arrive.direction } : {}),
        ...(depart ? { departDirection: depart.direction } : {}),
      }
    })
}

/** 从路线计划生成一次发出的路线包，点的方向和路段顺序一并固化。 */
export function makeRoutePackage(
  plan: RoutePlan,
  meta: { packageId: string; version: number; issuedAt: string },
): RoutePackage {
  const points = directionsFor(plan.points, plan.legs)
  const legs = plan.legs
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((leg) => ({ ...leg }))
  const draft: PackageDraft = {
    packageId: meta.packageId,
    routeNo: plan.routeNo,
    version: meta.version,
    planRevision: plan.revision,
    issuedAt: meta.issuedAt,
    points,
    legs,
  }
  const readable = [
    `复访路线 ${plan.routeNo} 版本 v${meta.version}（包 ${meta.packageId}）`,
    ...points.map((point, index) => {
      const direction = point.departDirection
        ? `行进方向：${point.departDirection}`
        : point.arriveDirection
          ? `到达方向：${point.arriveDirection}`
          : '方向：无'
      return `第${index + 1}点 [${point.ref}] ${point.name} 坐标 ${point.coordinate}｜${direction}`
    }),
  ]
  return {
    kind: 'revisit-route-package',
    formatVersion: 1,
    ...draft,
    readable,
    integrity: {
      pointCount: points.length,
      legCount: legs.length,
      snapshotHash: snapshotHash(draft),
    },
  }
}

export type PackageCheck = { ok: true } | { ok: false; message: string }

/**
 * 完整性校验：点标识唯一、路段首尾相接且顺序连续、校验和一致。
 * 任何一项不过都说明不是同一次发出的完整路线，不能拿来出发。
 */
export function verifyRoutePackage(value: RoutePackage): PackageCheck {
  if (value.kind !== 'revisit-route-package' || value.formatVersion !== 1) {
    return { ok: false, message: '不是可识别的复访路线包' }
  }
  if (!value.packageId?.trim() || !value.routeNo?.trim()) {
    return { ok: false, message: '路线包缺少包标识或路线编号' }
  }
  if (!Array.isArray(value.points) || value.points.length < 2) {
    return { ok: false, message: '路线包点位不足，无法组成完整路线' }
  }
  if (!Array.isArray(value.legs) || value.legs.length !== value.points.length - 1) {
    return { ok: false, message: '路线包路段数量与点位不匹配' }
  }
  const refs = new Set(value.points.map((point) => point.ref))
  if (refs.size !== value.points.length) {
    return { ok: false, message: '路线包内点位标识重复' }
  }
  for (const point of value.points) {
    if (!point.ref?.trim() || !point.name?.trim() || !point.coordinate?.trim()) {
      return { ok: false, message: '路线包存在缺少标识、名称或坐标的点位' }
    }
  }
  const ordered = value.points.slice().sort((a, b) => a.order - b.order)
  if (ordered.some((point, index) => point.order !== index + 1)) {
    return { ok: false, message: '路线包点位顺序不连续，不是同一次发出的路线' }
  }
  const orderedLegs = value.legs.slice().sort((a, b) => a.order - b.order)
  for (let index = 0; index < orderedLegs.length; index += 1) {
    const leg = orderedLegs[index]
    if (leg.order !== index + 1) {
      return { ok: false, message: '路线包路段顺序不连续，不是同一次发出的路线' }
    }
    if (leg.from !== ordered[index].ref || leg.to !== ordered[index + 1].ref) {
      return { ok: false, message: '路线包路段与点位顺序对不上，不是同一次发出的路线' }
    }
    if (!leg.direction?.trim()) {
      return { ok: false, message: '路线包存在缺少行进方向的路段' }
    }
  }
  if (
    value.integrity?.pointCount !== value.points.length ||
    value.integrity?.legCount !== value.legs.length ||
    value.integrity?.snapshotHash !== snapshotHash(value)
  ) {
    return { ok: false, message: '路线包内容与发出时的快照不一致，只允许使用完整路线' }
  }
  return { ok: true }
}

/**
 * 找出请求包与当前完整路线之间的差异（按点标识和路段顺序比对，不看名字）：
 * 点位改名、坐标更正、路段方向更正都算，必须整条路线完整才放行。
 */
export function changedPoints(requested: RoutePackage, current: RoutePackage): PackageChange[] {
  const currentByRef = new Map(current.points.map((point) => [point.ref, point]))
  const coordinateChanges: PackageChange[] = requested.points
    .filter((point) => {
      const now = currentByRef.get(point.ref)
      return now ? now.coordinate !== point.coordinate : true
    })
    .map((point) => {
      const now = currentByRef.get(point.ref)
      return {
        ref: point.ref,
        name: point.name,
        oldCoordinate: point.coordinate,
        newCoordinate: now?.coordinate ?? '',
      }
    })
  const currentLegs = new Map(current.legs.map((leg) => [`${leg.from}>${leg.to}`, leg]))
  const directionChanges: PackageChange[] = requested.legs
    .filter((leg) => {
      const now = currentLegs.get(`${leg.from}>${leg.to}`)
      return now ? now.direction !== leg.direction : true
    })
    .map((leg) => {
      const now = currentLegs.get(`${leg.from}>${leg.to}`)
      const point = requested.points.find((item) => item.ref === leg.from)
      return {
        ref: leg.from,
        name: point?.name ?? leg.from,
        oldCoordinate: point?.coordinate ?? '',
        newCoordinate: currentByRef.get(leg.from)?.coordinate ?? '',
        oldDirection: leg.direction,
        newDirection: now?.direction ?? '',
      }
    })
  // 已按坐标列出的点不再重复列方向变化。
  const covered = new Set(coordinateChanges.map((item) => item.ref))
  return [...coordinateChanges, ...directionChanges.filter((item) => !covered.has(item.ref))]
}

export function pointSnapshot(pkg: RoutePackage, ref: string): RoutePointSnapshot | undefined {
  return pkg.points.find((point) => point.ref === ref)
}

/** 该点的行进方向：优先取走向下一点的方向，末点取到达方向。 */
export function pointDirection(point: RoutePointSnapshot): string {
  return point.departDirection ?? point.arriveDirection ?? ''
}
