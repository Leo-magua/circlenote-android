// Run after npm run build:hermes. Serve the APK frontend in memory, with fixture data only.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const guide = readFileSync('android/app/src/main/assets/seed-notes/00-开始使用.html', 'utf8')
const out = 'artifacts/spatial'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true })
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  page.setDefaultTimeout(5000)
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://localhost') return route.abort()
    const path = /^\/assets\/[\w.-]+$/.test(url.pathname) ? url.pathname : 'index.html'
    return route.fulfill({ path: join('www', path) })
  })
  await page.addInitScript(content => {
    window.androidBridge = {}
    const project = { id: 'CircleNote', name: '手机本地笔记', path: 'CircleNote', assetRoot: 'file:///fixture' }
    const files = {
      '00-当前使用指南.html': content,
      '海边散步计划.md': '# 海边散步计划\n\n从灯塔出发，沿着海岸走到老码头。\n\n## 周六下午\n\n- 相机和备用电池\n- 防风外套\n- 沿途的咖啡店\n\n> 日落前半小时到观景台。',
      '阅读摘记.txt': '摘抄和灵感',
      '周末灵感清单.md': '# 周末灵感清单',
    }
    const version = (number, day, title) => ({
      id: String(number).padStart(32,'0'), number, title, created: new Date(2026, 11, day, 16, 30).getTime(),
      provenance: { kind:'manual' },
    })
    let staged
    const services = {
      ProjectPages: {
        directories: () => ({ sources: [{ id: 'a'.repeat(40), repo: 'example/notes', label: '项目笔记', branch: 'main', folder: '', connected: true,
          files: [{ name: '城市漫游手册.html', draft: false, cached: true }] }] }),
        read: () => ({ html: '<h1>城市漫游手册</h1>', sha: 'abc123def', connected: true, status: 'GitHub' }),
        stage: args => { staged = args },
        publish: args => {
          if (staged?.html !== args.html || args.base !== 'abc123def' || args.name !== '城市漫游手册.html') {
            throw new Error('Unexpected project or stale draft')
          }
          return { sha: 'def123abc' }
        },
      },
      LocalNotebook: {
        projects: () => ({ projects: [project] }),
        tree: () => ({ tree: { type: 'dir', path: '', name: 'CircleNote', children: Object.keys(files).map((path, i) =>
          ({ type: 'file', path, name: path, ext: path.slice(path.lastIndexOf('.')), mtime: Date.UTC(2026, 11, 18 - i, 9) / 1000 })) } }),
        read: ({ path }) => ({ content: files[path], ext: path.slice(path.lastIndexOf('.')), mtime: Date.now() / 1000, editable: true }),
        artifactsList: () => ({ artifacts: {
          '海边散步计划.md': { versions: [version(1, 15, '从灯塔出发，沿海岸走到老码头。'), version(2, 18, '补充了日落前的拍摄路线和随身物品。')] },
          '阅读摘记.txt': { versions: [version(1, 17, '整理了本周的阅读笔记。')] },
        } }),
      },
      UiUpdates: { ready: () => ({}), status: () => ({}), check: () => ({}) },
      EmbeddedHermes: { getSettings: () => ({ provider: 'stepfun', model: 'step-5-preview' }) },
      CloudAsr: { getSettings: () => ({ active: 'stepfun', profiles: { stepfun: {} } }) },
    }
    window.Capacitor = {
      PluginHeaders: Object.entries(services).map(([name, plugin]) => ({
        name, methods: Object.keys(plugin).map(key => ({ name: key, rtype: 'promise' })),
      })),
      nativePromise: async (name, method, options) => services[name][method](options),
      convertFileSrc: src => src,
    }
    localStorage.setItem('circlenote.connectors.v2',JSON.stringify([{id:'local',name:project.name,address:location.origin,port:'',path:project.path,type:'本地服务'}]))
    localStorage.setItem('circlenote.default-notebook-import.v1','1')
  }, guide)
  const snap = async name => {
    await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())))
    await page.screenshot({ path: join(out, name+'.png'), animations: 'disabled' })
  }
  const directory = page.locator('.directory-scroll')
  const search = page.getByRole('searchbox')
  await page.goto('https://localhost/')
  await page.locator('.tree-file').last().waitFor()
  assert.equal(await page.locator('.tree-file').count(), 5)
  await snap('directory')
  assert.equal(await page.locator('.browse-title img').count(), 0)
  await page.getByLabel('笔记操作 阅读摘记.txt').click()
  await page.getByRole('menuitem',{name:'删除笔记'}).click()
  await page.getByRole('alertdialog').getByRole('button',{name:'取消'}).click()
  assert.equal(await page.locator('.tree-file').count(), 5)
  await search.fill('散步')
  assert.equal(await page.locator('.tree-file').count(), 1)
  await search.fill('没有匹配')
  await page.getByText('没有匹配的笔记，试试其他关键词。').waitFor()
  await page.getByLabel('清空搜索').click()
  await page.getByRole('link',{ name:'设置' }).click()
  await page.getByText('GitHub 目录').waitFor()
  await snap('settings')
  await page.getByText('内置 Hermes',{exact:true}).first().click()
  await page.getByRole('region',{ name:'内置 Hermes 设置' }).waitFor()
  await page.getByLabel('返回笔记管理页').click()
  await page.getByRole('link',{ name:'时间轴' }).click()
  await page.locator('.timeline-scroll').waitFor()
  await page.locator('.timeline-result').first().waitFor()
  assert.equal(await page.locator('.timeline-result').count(), 3)
  await snap('timeline')
  await page.getByRole('link',{ name:'文件树' }).click()
  await page.locator('.tree-file').last().waitFor()
  for (const width of [320, 360, 412]) {
    await page.setViewportSize({ width, height: 565 })
    await directory.evaluate(el => { el.scrollTop = el.scrollHeight })
    const last = await page.locator('.tree-file').last().boundingBox()
    assert.ok(last.y + last.height <= (await page.locator('.browse-dock').boundingBox()).y)
    assert.ok(await directory.evaluate(el => el.scrollWidth <= el.clientWidth))
  }
  await page.setViewportSize({ width: 884, height: 808 })
  await page.locator('.tree-file').filter({hasText:'00-当前使用指南.html'}).click()
  await page.frameLocator('.html-note-preview').locator('h1').waitFor()
  await directory.evaluate(el => { el.scrollTop = 0 })
  await snap('fold')
  await page.getByLabel('更多操作',{exact:true}).click()
  await page.locator('.reader-menu').waitFor()
  await snap('menu')
  await page.keyboard.press('Escape')
  await page.locator('.reader-menu').waitFor({ state:'detached' })
  await page.locator('.tree-file').filter({hasText:'城市漫游手册.html'}).click()
  await page.frameLocator('.html-note-preview').getByText('城市漫游手册').waitFor()
  assert.equal(await page.getByText('从 GitHub 刷新').count(), 0)
  await page.getByLabel('更多操作',{exact:true}).click()
  await page.getByText('从 GitHub 刷新').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.reader-menu').waitFor({ state:'detached' })
  await page.getByRole('button',{ name:'切换到编辑模式' }).click()
  await page.getByLabel('笔记原文编辑器').fill('<h1>城市漫游手册</h1><p>新增路线</p>')
  assert.equal(await page.getByRole('menuitem',{ name:'保存到 GitHub' }).count(), 0)
  await page.getByLabel('更多操作',{exact:true}).click()
  await page.getByRole('menuitem',{ name:'保存到 GitHub' }).click()
  await page.locator('.reader-menu').waitFor({ state:'detached' })
  await page.frameLocator('.html-note-preview').getByText('新增路线').waitFor()
  await page.getByLabel('更多操作',{exact:true}).click()
  await page.locator('.reader-menu-status').getByText('已同步到 GitHub').waitFor()
  assert.deepEqual(errors, [])
  console.log('Spatial: directory, search, settings, timeline, dock clearance, split preview and GitHub menu/edit/save fixture passed')
} catch (e) {
  console.error(errors)
  throw e
} finally {
  await browser.close()
}
