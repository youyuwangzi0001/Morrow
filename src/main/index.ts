import { app, BrowserWindow, Menu, Tray, crashReporter, nativeImage, protocol, screen, session } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { disposeAgentRuntime, registerIpcHandlers } from './ipc'
import { installFeatureIpc } from './feature-ipc'
import { registerFeatureModules } from './features'
import { getSubscriptionService } from './subscriptions'
import { getQoderSubscriptionService } from './subscriptions'
import { allAgentServices } from './subscriptions'
import { openExternalQuiet } from './workspace'
import { handlePreviewProtocol } from './workspace'
import { ARTIFACT_PREVIEW_SCHEME, handleArtifactPreview } from './artifacts'
import { ensureDataDirs, resolveDataDir } from './workspace'
import { getWorkspaceIsolationService } from './workspace-isolation'
import { installMcpRuntimeEnv } from './memory'
import { configureMemoryRuntime } from './memory'
import { configureCollaborationStoreRuntime } from './collaboration'
import { configureProjectsRuntime } from './runtime'
import { getCommandSandboxService } from './sandbox'
import { disposeGlobalShortcut, refreshGlobalShortcut } from './shortcuts'
import { getTerminalManager } from './terminal-manager'
import { stopLocalTts } from './tts-local'
import { setSystemProxyResolver } from '../core/web-proxy'
import { configurePermissionRulesRuntime } from './runtime'
import { initializeTokenActivity } from './runtime'
import { configureIsland, createIsland, hideIsland, markIslandRead, toggleIsland, currentAppUserModelId, configureWindowFocus, queueFocusSession, focusSession } from './runtime'
import { consumeFocusIntent, peekFocusIntent } from './launch-intent'
import { disposeScheduleRuntime, initializeScheduleRuntime } from './schedules'
import {
  attachIconTray,
  attachIconWindow,
  configureLifecycle,
  currentIconTheme,
  handleMainWindowClose,
  isAppQuitting,
  loadAppIcon,
  markAppQuitting,
  quitApp,
  requestCloseFromIsland
} from './runtime'
import { log } from './logger'
import { applyRelaySettings, shutdownRelay } from './relay'
import { isLoginSession } from './workspace'
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'morrow-file',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
  },
  {
    scheme: ARTIFACT_PREVIEW_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false, stream: true }
  }
])
const dataDir = resolveDataDir()
app.setPath('userData', dataDir)
if (app.isPackaged) {
  try {
    crashReporter.start({ productName: 'Morrow', uploadToServer: false, compress: false })
  } catch (err) {
    log.warn('crash reporter start failed', { error: String(err) })
  }
}
process.on('uncaughtException', (error) => {
  log.error('uncaught exception', { error: error.stack || error.message })
})
process.on('unhandledRejection', (reason) => {
  log.error('unhandled rejection', {
    error: reason instanceof Error ? reason.stack || reason.message : String(reason)
  })
})
const launchFocusSession = peekFocusIntent()
const gotLock = app.requestSingleInstanceLock(launchFocusSession ? { focusSession: launchFocusSession } : {})
if (!gotLock) {
  app.quit()
} else {
  if (launchFocusSession) consumeFocusIntent()
  bootstrap(dataDir)
  if (launchFocusSession) queueFocusSession(launchFocusSession)
}
function bootstrap(dataDir: string): void {
  const appUserModelId = currentAppUserModelId()
  if (appUserModelId) app.setAppUserModelId(appUserModelId)
  log.info('app user model id', { appUserModelId: appUserModelId ?? 'default', execPath: process.execPath })
  ensureDataDirs()
  configureMemoryRuntime(dataDir)
  configureProjectsRuntime(dataDir)
  configurePermissionRulesRuntime(dataDir)
  configureCollaborationStoreRuntime(dataDir)
  installMcpRuntimeEnv(process.env, dataDir)
  app.on('second-instance', (_event, _argv, _workingDirectory, additionalData) => {
    const focus = (additionalData as { focusSession?: unknown } | null | undefined)?.focusSession
    if (typeof focus === 'string' && focus) {
      log.info('second instance focus request', { sessionId: focus })
      focusSession(focus)
      return
    }
    showMainWindow()
  })
  app.whenReady().then(() => {
    log.info('app ready', { dataDir, version: app.getVersion(), packaged: app.isPackaged })
    setSystemProxyResolver(async (url) => {
      try {
        return await session.defaultSession.resolveProxy(url)
      } catch {
        return null
      }
    })
    installSecurityPolicy()
    protocol.handle('morrow-file', handlePreviewProtocol)
    protocol.handle(ARTIFACT_PREVIEW_SCHEME, handleArtifactPreview)
    Menu.setApplicationMenu(null)
    registerIpcHandlers()
    registerFeatureModules()
    installFeatureIpc()
    void getSubscriptionService().restore()
    void getQoderSubscriptionService().restore()
    for (const service of allAgentServices()) void service.restore()
    initializeTokenActivity()
    void getCommandSandboxService().refresh()
    configureLifecycle(() => mainWindow)
    configureWindowFocus(showMainWindow)
    createWindow()
    configureIsland({ openMain: showMainWindow, requestClose: () => void requestCloseFromIsland() })
    createIsland()
    createTray()
    initializeScheduleRuntime()
    refreshGlobalShortcut()
    void applyRelaySettings().catch((err) => log.warn('relay start failed', String(err)))
    setTimeout(() => {
      void getWorkspaceIsolationService()
        .pruneAll()
        .then((result) => {
          if (result.removedCopies > 0 || result.removedBases > 0) {
            log.info('collaboration workspace cleanup', {
              removedCopies: result.removedCopies,
              removedBases: result.removedBases,
              freedMB: Math.round(result.freedBytes / (1024 * 1024))
            })
          }
        })
        .catch((err) => log.warn('collaboration workspace cleanup failed', { error: String(err) }))
    }, 15_000).unref?.()
    app.on('activate', () => {
      if (!mainWindow || mainWindow.isDestroyed()) createWindow()
    })
  })
  app.on('before-quit', () => {
    markAppQuitting()
  })
  app.on('will-quit', () => {
    void shutdownRelay()
    disposeScheduleRuntime()
    disposeAgentRuntime()
    stopLocalTts()
    void getSubscriptionService().dispose()
    void getQoderSubscriptionService().dispose()
    for (const service of allAgentServices()) void service.dispose()
    disposeGlobalShortcut()
    try {
      getTerminalManager().dispose()
    } catch {
    }
    hideIsland(true)
    if (tray && !tray.isDestroyed()) tray.destroy()
    tray = null
  })
  app.on('window-all-closed', () => {
    if (isAppQuitting()) return
  })
  app.on('child-process-gone', (_event, details) => {
    log.warn('child process gone', {
      type: details.type,
      reason: details.reason,
      exitCode: details.exitCode,
      serviceName: 'serviceName' in details ? details.serviceName : undefined
    })
  })
  app.on('web-contents-created', (_event, contents) => {
    try {
      if (isLoginSession(contents.session)) return
    } catch {
    }
    const testMode = process.env.MORROW_TEST === '1' || process.argv.includes('--test-mode')
    const devUrl = process.env.ELECTRON_RENDERER_URL
    const rendererFileUrl = pathToFileURL(join(__dirname, '../renderer/index.html')).href
    const isAppUrl = (url: string): boolean => {
      if (devUrl) {
        try {
          return new URL(url).origin === new URL(devUrl).origin
        } catch {
          return false
        }
      }
      return url === rendererFileUrl || url.startsWith(`${rendererFileUrl}#`)
    }
    contents.setWindowOpenHandler(({ url }) => {
      if (!testMode && /^https?:/i.test(url)) openExternalQuiet(url)
      return { action: 'deny' }
    })
    contents.on('will-navigate', (event, url) => {
      if (!isAppUrl(url)) {
        event.preventDefault()
        if (!testMode && /^https?:/i.test(url)) openExternalQuiet(url)
      }
    })
    contents.on('will-attach-webview', (event) => event.preventDefault())
  })
}
function installSecurityPolicy(): void {
  const forceCsp = process.env.MORROW_TEST_CSP === '1'
  if (!app.isPackaged && !forceCsp) return
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.url.startsWith(`${ARTIFACT_PREVIEW_SCHEME}:`)) {
      callback({ responseHeaders: details.responseHeaders })
      return
    }
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: morrow-file:; media-src 'self' blob: morrow-file:; font-src 'self' data:; connect-src 'self' http://127.0.0.1:* http://localhost:* morrow-file:; frame-src 'self' data: blob: morrow-artifact:; worker-src 'self' blob:; object-src 'none'; base-uri 'none';"
        ]
      }
    })
  })
}
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
export function showMainWindow(): void {
  const win = mainWindow
  if (!win || win.isDestroyed()) {
    createWindow()
    return
  }
  if (win.isMinimized()) win.restore()
  win.setSkipTaskbar(false)
  win.show()
  win.focus()
  win.flashFrame(false)
}
function createTray(): void {
  if (tray && !tray.isDestroyed()) return
  const trayImage = loadAppIcon('tray-dark.png') ?? loadAppIcon('icon-dark.png') ?? nativeImage.createEmpty()
  let image = trayImage
  if (!image.isEmpty()) image = image.resize({ width: 16, height: 16 })
  tray = new Tray(image)
  attachIconTray(tray)
  tray.setToolTip('Morrow')
  const menu = Menu.buildFromTemplate([
    { label: '打开 Morrow', click: () => showMainWindow() },
    { label: '显示 / 隐藏桌面小伙伴', click: () => toggleIsland() },
    { label: '桌面伙伴快捷键：设置 → 快捷键', enabled: false },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        quitApp()
      }
    }
  ])
  tray.setContextMenu(menu)
  tray.on('click', () => showMainWindow())
  tray.on('double-click', () => showMainWindow())
}
export function createWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow
  const isTest = process.env.MORROW_TEST === '1' || process.argv.includes('--test-mode')
  const scaleFactor = screen.getPrimaryDisplay().scaleFactor || 1
  const targetPhysicalWidth = 2100
  const targetPhysicalHeight = 1200
  const toDip = (physical: number): number => Math.max(1, Math.round(physical / scaleFactor))
  const windowWidth = toDip(targetPhysicalWidth)
  const windowHeight = toDip(targetPhysicalHeight)
  log.info('window sizing', { scaleFactor, windowWidth, windowHeight, targetPhysicalWidth, targetPhysicalHeight })
  const windowIconImage = loadAppIcon(`icon-${currentIconTheme()}.png`)
  const windowIcon = windowIconImage ? windowIconImage.resize({ width: 256, height: 256 }) : null
  mainWindow = new BrowserWindow({
    width: windowWidth,
    height: windowHeight,
    minWidth: toDip(1200),
    minHeight: toDip(760),
    center: true,
    show: false,
    skipTaskbar: false,
    frame: false,
    backgroundColor: '#0B0D10',
    title: 'Morrow',
    autoHideMenuBar: true,
    ...(windowIcon ? { icon: windowIcon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      webviewTag: false
    }
  })
  mainWindow.once('ready-to-show', () => {
    const win = mainWindow
    if (!win) return
    win.webContents.setBackgroundThrottling(false)
    win.show()
    win.focus()
    attachIconWindow(win)
    setTimeout(() => {
      if (!win || win.isDestroyed()) return
      win.setSize(toDip(targetPhysicalWidth), toDip(targetPhysicalHeight))
    }, 900)
  })
  mainWindow.on('maximize', () => emitWindowState(true))
  mainWindow.on('unmaximize', () => emitWindowState(false))
  mainWindow.on('enter-full-screen', () => emitWindowState(true))
  mainWindow.on('leave-full-screen', () => emitWindowState(false))
  mainWindow.on('focus', () => {
    try {
      mainWindow?.flashFrame(false)
    } catch {
    }
    markIslandRead()
  })
  mainWindow.on('close', (event) => {
    const win = mainWindow
    if (!win || win.isDestroyed()) return
    handleMainWindowClose(event, win)
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  attachIconWindow(mainWindow)
  let rendererRecoveries = 0
  let lastRendererRecovery = 0
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    log.error('main renderer process gone', { reason: details.reason, exitCode: details.exitCode })
    const win = mainWindow
    if (!win || win.isDestroyed() || details.reason === 'clean-exit') return
    const now = Date.now()
    if (now - lastRendererRecovery > 60_000) rendererRecoveries = 0
    if (rendererRecoveries >= 2) {
      log.warn('skip renderer reload after repeated crashes')
      return
    }
    rendererRecoveries += 1
    lastRendererRecovery = now
    setTimeout(() => {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.reload()
    }, 800)
  })
  mainWindow.on('unresponsive', () => log.warn('main window unresponsive'))
  mainWindow.on('responsive', () => log.info('main window responsive'))
  mainWindow.webContents.on('unresponsive', () => log.warn('main renderer unresponsive'))
  mainWindow.webContents.on('responsive', () => log.info('main renderer responsive'))
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) {
    void mainWindow.loadURL(devUrl)
    if (!isTest) mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return mainWindow
}
export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}
function emitWindowState(maximized: boolean): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('morrow:window-state', {
    maximized,
    focused: mainWindow.isFocused(),
    fullscreen: mainWindow.isFullScreen()
  })
}
