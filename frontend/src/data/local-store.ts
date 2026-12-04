import { SEED_ROWS } from './seed'
import { ROUTE_LOCATION_SEED, ROUTE_PACKAGE_SEED, ROUTE_PLAN_SEED, ROUTE_SEED } from './route-seed'
import type { RoutePackage, RoutePlan } from '@/domain/route-package'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'field-sampler:entries'

// 路线计划与已发出的复访路线包是「同一次发出的路线」的源头，单独落盘。
export const ROUTE_PLANS_KEY = 'field-sampler:route-plans'
export const ROUTE_PACKAGES_KEY = 'field-sampler:route-packages'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function seedFallback(): Record<string, EntryRow[]> {
  const fallback = clone(SEED_ROWS)
  for (const [key, rows] of Object.entries(ROUTE_SEED)) {
    fallback[key] = [...(fallback[key] ?? []), ...clone(rows)]
  }
  fallback.location = [...(fallback.location ?? []), ...clone(ROUTE_LOCATION_SEED.location ?? [])]
  return fallback
}

function readStorage(): Record<string, EntryRow[]> {
  const fallback = seedFallback()
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, EntryRow[]>
    const merged = { ...fallback, ...parsed }
    // 旧浏览器里可能还没有 R4 的复访点位：按点位标识补齐，不覆盖已有同名点。
    const location = [...(merged.location ?? [])]
    for (const seedRow of ROUTE_LOCATION_SEED.location ?? []) {
      const ref = String((seedRow.meta ?? {}).ref ?? seedRow['点位编号'] ?? '')
      if (!location.some((row) => String((row.meta ?? {}).ref ?? row['点位编号'] ?? '') === ref)) {
        location.push(clone(seedRow))
      }
    }
    merged.location = location
    return merged
  } catch {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let cache: Record<string, EntryRow[]> | null = null

export function allRows(): Record<string, EntryRow[]> {
  if (cache === null) {
    cache = readStorage()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  const next = { ...allRows(), [key]: rows }
  cache = next
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(seedFallback()[key] ?? [])
  saveRows(key, rows)
  return rows
}

// ---- 路线计划与已发出的路线包 ----

function readJson<T>(key: string): T | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  const raw = window.localStorage.getItem(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  window.localStorage.setItem(key, JSON.stringify(value))
}

export function loadRoutePlans(): Record<string, RoutePlan> {
  const stored = readJson<Record<string, RoutePlan>>(ROUTE_PLANS_KEY)
  return { ...clone(ROUTE_PLAN_SEED), ...(stored ?? {}) }
}

export function saveRoutePlan(plan: RoutePlan): void {
  writeJson(ROUTE_PLANS_KEY, { ...loadRoutePlans(), [plan.routeNo]: plan })
}

export function loadRoutePackages(): RoutePackage[] {
  const stored = readJson<RoutePackage[]>(ROUTE_PACKAGES_KEY)
  return stored ? clone(stored) : clone(ROUTE_PACKAGE_SEED)
}

export function saveRoutePackage(pkg: RoutePackage): void {
  const existing = loadRoutePackages().filter((item) => item.packageId !== pkg.packageId)
  writeJson(ROUTE_PACKAGES_KEY, [...existing, clone(pkg)])
}

export function storageKey(): string {
  return STORAGE_KEY
}
