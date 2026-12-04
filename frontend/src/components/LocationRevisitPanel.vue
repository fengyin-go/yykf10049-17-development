<template>
  <section class="package-panel" data-testid="location-revisit-panel">
    <header class="package-head">
      <div>
        <h3>R4 点位复访</h3>
        <p class="page-desc">
          凭复访路线包标识在采样点位登记出发。同名的两个点按点位标识区分，观察位置互不替换。
        </p>
      </div>
    </header>

    <p v-if="message" class="package-message" data-testid="package-message" :data-tone="tone">{{ message }}</p>

    <div class="todo-board" data-testid="revisit-todo">
      <h3>点位复访待办</h3>
      <p class="page-desc">出发申请一提交就同步到这里；待重核的保留原选择和需更换的坐标。</p>
      <table class="data-table">
        <thead><tr><th>点位标识</th><th>点位名称</th><th>采样点位编号</th><th>待办来源包</th><th>待办状态</th></tr></thead>
        <tbody>
          <tr v-for="item in todos" :key="`${item.ref}-${item.requestId}`" :data-testid="`todo-${item.ref}-${item.requestId}`">
            <td>{{ item.ref }}</td>
            <td>{{ item.name }}</td>
            <td>{{ item.locationNo }}</td>
            <td>{{ item.packageId }}</td>
            <td :data-testid="`todo-state-${item.ref}`">{{ item.state }}</td>
          </tr>
          <tr v-if="!todos.length"><td colspan="5" class="empty-state">暂无点位复访待办</td></tr>
        </tbody>
      </table>
    </div>

    <div class="revisit-grid">
      <div class="revisit-col">
        <label class="create-field">
          <span>凭哪份路线包</span>
          <select v-model="packageId" data-testid="select-package" @change="onPackageChange">
            <option v-for="pkg in packages" :key="pkg.packageId" :value="pkg.packageId">
              {{ pkg.packageId }} · v{{ pkg.version }} · 修订 {{ pkg.planRevision }}
            </option>
          </select>
        </label>
        <p class="page-desc" data-testid="points-note">
          上面列出的点位来自这同一份包：同名的点最多 {{ sameNameCount }} 处同名，各自带标识，选哪个就按哪个的坐标和方向登记。
        </p>
        <p v-if="activePackage" class="page-desc" data-testid="package-integrity">
          包完整性：{{ verify(activePackage).ok ? '完整路线' : '不完整' }}
          ｜ 路线编号 {{ activePackage.routeNo }} ｜ 发出 {{ activePackage.issuedAt }}
        </p>

        <label class="create-field">
          <span>选择点位（同名点按标识各自列出）</span>
          <select v-model="pointRef" data-testid="select-point" @change="onPointChange">
            <option v-for="point in activePackage?.points ?? []" :key="point.ref" :value="point.ref">
              [{{ point.ref }}] {{ point.name }} — {{ point.coordinate }}
            </option>
          </select>
        </label>

        <dl v-if="selection" class="selection-detail" data-testid="selection-detail">
          <dt>点位标识</dt><dd data-testid="selection-ref">{{ selection.pointRef }}</dd>
          <dt>点位名称</dt><dd data-testid="selection-name">{{ selection.pointName }}</dd>
          <dt>包上坐标</dt><dd data-testid="selection-coordinate">{{ selection.coordinate }}</dd>
          <dt>包上方向</dt><dd data-testid="selection-direction">{{ selection.direction }}</dd>
        </dl>

        <p class="page-actions">
          <button class="btn primary" type="button" data-testid="submit-departure" :disabled="!selection" @click="submit">
            提交出发申请
          </button>
          <button
            v-if="pendingRequest"
            class="btn"
            type="button"
            data-testid="approve-departure"
            @click="approve"
          >
            按整包重核放行
          </button>
          <button
            v-if="pendingRequest"
            class="btn"
            type="button"
            data-testid="retry-current"
            @click="retry"
          >
            换用当前整包坐标后放行
          </button>
          <button class="btn" type="button" data-testid="confirm-arrival" :disabled="!selection" @click="arrive">
            到点确认回访
          </button>
        </p>
      </div>

      <div class="revisit-col">
        <h3>本点位的出发与回访</h3>
        <p v-if="!locationRow" class="page-desc">该点位标识在采样点位里还没有登记。</p>
        <template v-else>
          <p class="page-desc" data-testid="location-summary">
            点位编号 {{ locationRow['点位编号'] }}｜经纬度值 {{ locationRow['经纬度值'] }}｜状态 {{ locationRow.status }}
          </p>
          <table class="data-table">
            <thead>
              <tr><th>申请</th><th>包</th><th>原坐标</th><th>原方向</th><th>状态</th><th>待重核</th></tr>
            </thead>
            <tbody>
              <tr v-for="item in departures" :key="item.id" :data-testid="`departure-${item.id}`" :data-state="item.state">
                <td>{{ item.id }}</td>
                <td>{{ item.packageId }} / v{{ item.version }}</td>
                <td :data-testid="`departure-coordinate-${item.id}`">{{ item.coordinate }}</td>
                <td :data-testid="`departure-direction-${item.id}`">{{ item.direction }}</td>
                <td :data-testid="`departure-state-${item.id}`">{{ item.state }}</td>
                <td>
                  <template v-if="item.changes?.length">
                    <span v-for="change in item.changes" :key="change.ref" :data-testid="`departure-change-${item.id}`">
                      {{ change.ref }} {{ change.oldCoordinate }} → {{ change.newCoordinate }}
                    </span>
                  </template>
                  <span v-else>—</span>
                </td>
              </tr>
              <tr v-if="!departures.length"><td colspan="6" class="empty-state">尚无出发申请</td></tr>
            </tbody>
          </table>

          <h3>已完成回访</h3>
          <p class="page-desc">按原始包标识可回查当时采用的起终方向。</p>
          <label class="create-field">
            <span>按原始包回查</span>
            <select v-model="historyPackageId" data-testid="history-package">
              <option v-for="pkg in histories" :key="pkg.packageId" :value="pkg.packageId">{{ pkg.packageId }}</option>
            </select>
          </label>
          <table class="data-table">
            <thead><tr><th>原始包</th><th>点位</th><th>当时方向</th><th>起终方向</th><th>完成时间</th></tr></thead>
            <tbody>
              <tr v-for="item in arrivalList" :key="`${item.packageId}-${item.arrivedAt}`" :data-testid="`arrival-${item.packageId}-${item.pointRef}`">
                <td>{{ item.packageId }}</td>
                <td>{{ item.pointRef }} {{ item.pointName }}</td>
                <td data-testid="arrival-direction">{{ item.direction }}</td>
                <td data-testid="arrival-leg-directions">
                  {{ item.arriveDirection ? `到达「${item.arriveDirection}」` : '起点' }}
                  ／
                  {{ item.departDirection ? `出发「${item.departDirection}」` : '终点' }}
                </td>
                <td>{{ item.arrivedAt }}</td>
              </tr>
              <tr v-if="!arrivalList.length"><td colspan="5" class="empty-state">尚无完成回访</td></tr>
            </tbody>
          </table>
        </template>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import {
  approveDeparture,
  arrivalsOf,
  replayByPackage,
  confirmArrival,
  departuresOf,
  findLocationByRef,
  listRoutePackages,
  refOf,
  retryWithCurrent,
  routeLocations,
  selectFromPackage,
  submitDeparture,
} from '@/api/visit-service'
import { verifyRoutePackage } from '@/domain/route-package'
import type { RoutePackage } from '@/domain/route-package'

const packages = ref<RoutePackage[]>([])
const packageId = ref('')
const pointRef = ref('')
// 每次落盘后 +1，让依赖本地数据的 computed 重新读取。
const tick = ref(0)
const message = ref('')
const tone = ref<'ok' | 'warn'>('ok')
let lastRequestId = 0

const activePackage = computed(() => packages.value.find((pkg) => pkg.packageId === packageId.value))
const selection = computed(() => {
  if (!activePackage.value || !pointRef.value) return null
  try {
    return selectFromPackage(activePackage.value, pointRef.value)
  } catch {
    return null
  }
})
const locationRow = computed(() => {
  void tick.value
  return pointRef.value ? findLocationByRef(pointRef.value) : undefined
})
const departures = computed(() => {
  void tick.value
  return locationRow.value ? departuresOf(locationRow.value) : []
})
const arrivals = computed(() => {
  void tick.value
  return locationRow.value ? arrivalsOf(locationRow.value) : []
})
const sameNameCount = computed(() => {
  const counts = new Map<string, number>()
  for (const point of activePackage.value?.points ?? []) {
    counts.set(point.name, (counts.get(point.name) ?? 0) + 1)
  }
  return Math.max(0, ...counts.values())
})
const pendingRequest = computed(() =>
  departures.value.find((item) => item.state === '待重核' && item.id === lastRequestId) ?? null,
)
const todos = computed(() => {
  void tick.value
  return routeLocations('R4').flatMap((row) => {
    const ref = refOf(row)
    const point = activePackage.value?.points.find((item) => item.ref === ref)
    return departuresOf(row)
      .filter((item) => item.state !== '已回访')
      .map((item) => ({
        ref,
        requestId: item.id,
        name: point?.name ?? String((row.meta ?? {}).pointName ?? ''),
        locationNo: String(row['点位编号'] ?? ref),
        packageId: item.packageId,
        state: item.state,
      }))
  })
})
const historyPackageId = ref('')
const histories = computed(() => {
  void tick.value
  const ids = new Set<string>()
  for (const pkg of listRoutePackages().filter((item) => item.routeNo === 'R4')) ids.add(pkg.packageId)
  for (const item of arrivals.value) ids.add(item.packageId)
  return [...ids].map((id) => ({ packageId: id }))
})
const arrivalList = computed(() => {
  void tick.value
  if (historyPackageId.value) return replayByPackage(historyPackageId.value)
  return arrivals.value
})

function verify(pkg: RoutePackage) {
  return verifyRoutePackage(pkg)
}

function reload() {
  tick.value += 1
  packages.value = listRoutePackages().filter((pkg) => pkg.routeNo === 'R4')
  if (!historyPackageId.value) historyPackageId.value = ''
  if (!packages.value.some((pkg) => pkg.packageId === packageId.value)) {
    // 默认落在现场手上的旧包，便于按旧包标识登记。
    packageId.value =
      packages.value.find((pkg) => pkg.packageId === 'R4-PKG-20261202-01')?.packageId ??
      packages.value[0]?.packageId ??
      ''
  }
  syncPoint()
}

function syncPoint() {
  const points = activePackage.value?.points ?? []
  if (!points.some((point) => point.ref === pointRef.value)) {
    pointRef.value = points.find((point) => point.ref === 'R4-02')?.ref ?? points[0]?.ref ?? ''
  }
}

function onPackageChange() {
  lastRequestId = 0
  // 切换回旧包时，把点选到本包上的同名第二个点，便于核对同名点不互相替换。
  syncPoint()
  tick.value += 1
}

function onPointChange() {
  lastRequestId = 0
}

type Decision = { state: string; message: string }

function showResult(result: Decision) {
  tone.value = result.state === '已允许' ? 'ok' : 'warn'
  message.value = result.message
}

function submit() {
  if (!selection.value) return
  try {
    const result = submitDeparture(selection.value)
    lastRequestId = result.requestId
    showResult(result)
    tick.value += 1
  } catch (error) {
    tone.value = 'warn'
    message.value = error instanceof Error ? error.message : '出发申请失败'
  }
}

function approve() {
  if (!pendingRequest.value) return
  try {
    const result = approveDeparture(pendingRequest.value.packageId, pendingRequest.value.pointRef, pendingRequest.value.id)
    showResult(result)
    tick.value += 1
  } catch (error) {
    tone.value = 'warn'
    message.value = error instanceof Error ? error.message : '重核失败'
  }
}

function retry() {
  const target = selection.value
  if (!target) return
  try {
    const result = retryWithCurrent(target.packageId, target.pointRef, pendingRequest.value?.id ?? 0)
    showResult(result)
    tick.value += 1
  } catch (error) {
    tone.value = 'warn'
    message.value = error instanceof Error ? error.message : '换用整包失败'
  }
}

function arrive() {
  if (!selection.value) return
  try {
    const result = confirmArrival(selection.value.packageId, selection.value.pointRef)
    if (!result.ok) throw new Error(result.message)
    tone.value = 'ok'
    message.value = `已按原始包 ${result.record.packageId} 完成回访，采用方向「${result.record.direction}」`
    tick.value += 1
  } catch (error) {
    tone.value = 'warn'
    message.value = error instanceof Error ? error.message : '回访确认失败'
  }
}

watch([packageId, pointRef], () => {
  packages.value = listRoutePackages().filter((pkg) => pkg.routeNo === 'R4')
})
reload()
</script>
