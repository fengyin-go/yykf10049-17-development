<template>
  <section class="package-panel" data-testid="route-package-panel">
    <header class="package-head">
      <div>
        <h3>复访路线包</h3>
        <p class="page-desc">
        整包下载，断网也能打开核对；包内点位按点位标识区分，同名的点各算各的。
        线上没有站点时可在浏览器直接打开下载的文件，本页按包内快照逐点列出坐标与方向。
      </p>
      </div>
      <div class="page-actions">
        <button class="btn" type="button" data-testid="issue-package" @click="issue">重新发出 R4 新包</button>
        <button
          class="btn primary"
          type="button"
          data-testid="download-latest-package"
          :disabled="!latest"
          @click="download(latest!)"
        >
          下载完整复访路线包
        </button>
        <label class="btn file-btn">
          打开已下载的路线包
          <input
            type="file"
            accept="application/json,.json"
            data-testid="open-package-file"
            @change="openFile"
          />
        </label>
      </div>
    </header>

    <p v-if="message" class="package-message" data-testid="package-message">{{ message }}</p>

    <table class="data-table package-table">
      <thead>
        <tr>
          <th>包标识</th><th>路线</th><th>版本</th><th>路线修订</th><th>发出时间</th><th>点/路段</th><th>完整性</th><th>操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="pkg in packages" :key="pkg.packageId" :data-testid="`package-row-${pkg.packageId}`">
          <td>{{ pkg.packageId }}</td>
          <td>{{ pkg.routeNo }}</td>
          <td>v{{ pkg.version }}</td>
          <td>{{ pkg.planRevision }}</td>
          <td>{{ pkg.issuedAt }}</td>
          <td>{{ pkg.points.length }} / {{ pkg.legs.length }}</td>
          <td>{{ verify(pkg).ok ? '完整' : '不完整' }}</td>
          <td>
            <button class="link" type="button" :data-testid="`download-package-${pkg.packageId}`" @click="download(pkg)">
              下载包
            </button>
            <button class="link" type="button" :data-testid="`view-package-${pkg.packageId}`" @click="view(pkg)">
              查看包内点位
            </button>
          </td>
        </tr>
      </tbody>
    </table>

    <div v-if="opened" class="opened-package" data-testid="opened-package">
      <h3>包内核对：{{ opened.packageId }}</h3>
      <p class="page-desc">v{{ opened.version }}，路线修订 {{ opened.planRevision }}，{{ opened.points.length }} 个点 / {{ opened.legs.length }} 段。</p>
      <p v-for="line in opened.readable" :key="line" class="readable-line">{{ line }}</p>
      <table class="data-table">
        <thead>
          <tr><th>顺序</th><th>点位标识</th><th>点位名称</th><th>坐标</th><th>行进方向</th></tr>
        </thead>
        <tbody>
          <tr v-for="point in opened.points" :key="point.ref" :data-testid="`opened-point-${point.ref}`">
            <td>{{ point.order }}</td>
            <td>{{ point.ref }}</td>
            <td>{{ point.name }}</td>
            <td>{{ point.coordinate }}</td>
            <td>{{ deliverDirection(point) }}</td>
          </tr>
        </tbody>
      </table>
      <ol class="leg-list">
        <li v-for="leg in opened.legs" :key="leg.order" :data-testid="`opened-leg-${leg.order}`">
          第 {{ leg.order }} 段：{{ refName(leg.from) }} → {{ refName(leg.to) }}，{{ leg.direction }}
        </li>
      </ol>
    </div>

    <p v-if="!opened" class="page-desc" data-testid="offline-hint">
      断网时也可打开本页：下载的包里已写入逐点坐标与方向，无需再请求网络。
    </p>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'

import {
  adoptPackage,
  downloadRoutePackage,
  issueNewPackage,
  listRoutePackages,
} from '@/api/visit-service'
import { pointDirection, verifyRoutePackage } from '@/domain/route-package'
import type { RoutePackage, RoutePointSnapshot } from '@/domain/route-package'

const packages = ref<RoutePackage[]>([])
const opened = ref<RoutePackage | null>(null)
const message = ref('')
const latest = ref<RoutePackage | null>(null)

function reload() {
  const all = listRoutePackages().filter((pkg) => pkg.routeNo === 'R4')
  packages.value = all
  latest.value = all.slice().sort((a, b) => b.version - a.version)[0] ?? null
}

function verify(pkg: RoutePackage) {
  return verifyRoutePackage(pkg)
}

function refName(refId: string): string {
  const point = opened.value?.points.find((item) => item.ref === refId)
  return point ? `${point.name}[${refId}]` : refId
}

function deliverDirection(point: RoutePointSnapshot): string {
  if (point.departDirection) return `向下一点：${point.departDirection}`
  if (point.arriveDirection) return `到达：${point.arriveDirection}`
  return '无'
}

function download(pkg: RoutePackage) {
  message.value = ''
  downloadRoutePackage(pkg)
  // 下载后立即按包内快照展开，断网时也能逐点核对。
  opened.value = pkg
  message.value = `已下载 ${pkg.packageId}，可按包内快照逐点核对`
}

function view(pkg: RoutePackage) {
  opened.value = pkg
  message.value = ''
}

function issue() {
  message.value = ''
  try {
    const pkg = issueNewPackage('R4')
    reload()
    message.value = `已发出 ${pkg.packageId}（v${pkg.version}）`
  } catch (error) {
    message.value = error instanceof Error ? error.message : '发出失败'
  }
}

async function openFile(event: Event) {
  message.value = ''
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const text = await file.text()
    const parsed = JSON.parse(text) as RoutePackage
    const verified = verifyRoutePackage(parsed)
    if (!verified.ok) throw new Error(verified.message)
    adoptPackage(parsed)
    opened.value = parsed
    reload()
    message.value = `已打开 ${parsed.packageId}（v${parsed.version}），可离线核对点位与方向`
  } catch (error) {
    opened.value = null
    message.value = error instanceof Error ? error.message : '路线包无法识别'
  } finally {
    input.value = ''
  }
}

reload()
</script>
