import type { EntryRow } from './types'
import type { RoutePlan } from '@/domain/route-package'
import { makeRoutePackage } from '@/domain/route-package'

// R4 复访路线的示例：第二个同名点在出发前刚更正过一次坐标。
// 路线计划、旧包、新包都从这里生成，保证包内点位与路段来自同一次发出。
export const R4_ROUTE_NO = 'R4'
export const R4_OLD_POINT_COORDINATE = 'N30°59′03″ E103°19′52″'
export const R4_NEW_POINT_COORDINATE = 'N30°59′24″ E103°20′07″'

const R4_POINTS = [
  {
    ref: 'R4-01',
    name: '岔路口',
    coordinate: 'N30°58′12″ E103°18′45″',
    altitude: '1420 米',
    order: 1,
  },
  {
    ref: 'R4-02',
    name: '岔路口',
    coordinate: R4_NEW_POINT_COORDINATE,
    altitude: '1510 米',
    order: 2,
    correctedAt: '2026-12-04T07:20:00+08:00',
  },
  {
    ref: 'R4-03',
    name: '杉木梁',
    coordinate: 'N31°00′10″ E103°21′30″',
    altitude: '1680 米',
    order: 3,
  },
]

const R4_LEGS = [
  { from: 'R4-01', to: 'R4-02', direction: '自西南向东北', order: 1 },
  { from: 'R4-02', to: 'R4-03', direction: '沿山脊向北偏东', order: 2 },
]

/** 更正前的那次路线（旧包的内容）。 */
export const R4_OLD_PLAN: RoutePlan = {
  routeNo: R4_ROUTE_NO,
  revision: 1,
  updatedAt: '2026-12-02T08:00:00+08:00',
  points: R4_POINTS.map((point) =>
    point.ref === 'R4-02' ? { ...point, coordinate: R4_OLD_POINT_COORDINATE, correctedAt: undefined } : { ...point },
  ),
  legs: R4_LEGS.map((leg) => ({ ...leg })),
}

/** 当前路线：第二个点已更正。 */
export const R4_CURRENT_PLAN: RoutePlan = {
  routeNo: R4_ROUTE_NO,
  revision: 2,
  updatedAt: '2026-12-04T07:30:00+08:00',
  points: R4_POINTS.map((point) => ({ ...point })),
  legs: R4_LEGS.map((leg) => ({ ...leg })),
}

/** 已发出的旧包：发给另一台浏览器、也是现场手上那一份。 */
export const R4_OLD_PACKAGE = makeRoutePackage(R4_OLD_PLAN, {
  packageId: 'R4-PKG-20261202-01',
  version: 1,
  issuedAt: '2026-12-02T08:05:00+08:00',
})

/** 已发出的新包：点位更正后重新发出。 */
export const R4_CURRENT_PACKAGE = makeRoutePackage(R4_CURRENT_PLAN, {
  packageId: 'R4-PKG-20261204-02',
  version: 2,
  issuedAt: '2026-12-04T07:35:00+08:00',
})

export const ROUTE_PLAN_SEED: Record<string, RoutePlan> = {
  [R4_ROUTE_NO]: R4_CURRENT_PLAN,
}

export const ROUTE_PACKAGE_SEED = [R4_OLD_PACKAGE, R4_CURRENT_PACKAGE]

// 采样点位上的 R4 两个同名点：点位编号就是路线包上的点位标识，按标识区分，不按名字合并。
export const R4_LOCATION_ROWS: EntryRow[] = R4_POINTS.map((point, index) => ({
  id: 100 + index,
  status: index === 0 ? '已确认' : '待确认',
  pending: index !== 0,
  abnormal: false,
  '点位编号': point.ref,
  '经纬度值': point.coordinate,
  '海拔高度': point.altitude,
  '地形描述': index === 1 ? '同名点位·山腰岔路' : index === 0 ? '同名点位·谷口岔路' : '山脊采样点',
  '负责人': '周队',
  '附注': index === 1 ? '出发前刚更正第二个同名点坐标' : '',
  meta: {
    routeNo: R4_ROUTE_NO,
    ref: point.ref,
    pointName: point.name,
    sequence: point.order,
  },
}))

export const ROUTE_SEED: Record<string, EntryRow[]> = {
  route: [
    {
      id: 4,
      status: '待确认',
      pending: true,
      abnormal: false,
      '路线编号': 'ROUT-R4',
      '起点坐标': R4_CURRENT_PLAN.points[0].coordinate,
      '终点坐标': R4_CURRENT_PLAN.points[R4_CURRENT_PLAN.points.length - 1].coordinate,
      '行进日期': '2026-12-04',
      '负责人': '周队',
      '附注': 'R4 复访路线，含两个同名岔路口',
      meta: { routeNo: R4_ROUTE_NO, revision: R4_CURRENT_PLAN.revision },
    },
  ],
}

export const ROUTE_LOCATION_SEED: Record<string, EntryRow[]> = {
  location: [...R4_LOCATION_ROWS],
}
