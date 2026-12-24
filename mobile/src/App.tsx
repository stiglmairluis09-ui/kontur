/**
 * Native shell for Android and iPhone: owns the health data, storage, sync and haptics, and hosts the Kontur UI.
 * The UI is a single local file. It can load nothing from the network. Map tiles come through this shell, if you switched streets on.
 */
import { Asset } from 'expo-asset'
import { File, Paths } from 'expo-file-system'
import * as Haptics from 'expo-haptics'
import * as Sharing from 'expo-sharing'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, BackHandler, Linking, Platform, StyleSheet, Text, View } from 'react-native'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { openIndex, type Boot, type Envelope, type Event, type PickedFile, type Reply } from '@core'
import ui from '../assets/app.html'
import { scheduleBackgroundSync } from './background'
import type { Backend } from './backend'
import * as impl from './health'
import * as imports from './imports'
import * as journal from './journal'
import * as picked from './picked'
import * as tiles from './tiles'

const health: Backend = impl

void SplashScreen.preventAutoHideAsync()

/**
 * What the first screen needs, read from this phone only. It starts before the interface has loaded, and
 * the first sync waits for it, so that the days of last time are there the moment the app opens.
 */
async function boot(): Promise<Boot> {
  // Only the first start after such an update takes a moment longer. It must not take forever.
  await Promise.race([health.prepare().catch(() => {}), new Promise(r => setTimeout(r, 4000))])
  const [status, facts, notes, prefs] = await Promise.all([health.status(), health.facts(), journal.all().catch(() => []), journal.prefs().catch(() => null)])
  const day = facts[openIndex(facts, Date.now())], last = day ? await health.stored(day.date).catch(() => null) : null
  return { status, facts, journal: notes, prefs, last }
}
let first: Promise<Boot> | null = boot()
const booted = first.then(() => {}, () => {})
// Once something newer is stored, the prepared answer is out of date
health.onChange(w => { if (w === 'changed') first = null })

async function share() {
  const f = new File(Paths.cache, 'kontur-export.json')
  if (f.exists) f.delete()
  await f.write(await health.exportAll(await journal.all()))
  try { await Sharing.shareAsync(f.uri, { mimeType: 'application/json', dialogTitle: 'Export my data' }) } finally { if (f.exists) f.delete() }
}
/** Another source may need another way to stay current while the app is closed */
const watch = () => { void scheduleBackgroundSync().catch(() => {}) }
async function answer(m: Envelope, route: (r: string) => void, swipe: (back: boolean) => void): Promise<unknown> {
  switch (m.type) {
    case 'boot': { const b = first ?? boot(); first = null; return b }
    case 'ready': return void SplashScreen.hideAsync()
    case 'facts': return health.facts()
    case 'records': return health.records(m.date)
    case 'sync': await health.resume(); return void (await health.sync())
    case 'permissions': await health.askFor(m.types); return watch()
    case 'openHealthApp': return health.openSettings()
    case 'googleSignIn': if (!health.googleSignIn) throw new Error('On Android, Google Health data arrives through Health Connect.'); await health.googleSignIn(m.clientId); return watch()
    case 'googleSignOut': return health.googleSignOut?.()
    case 'setMaxHr': return health.setMaxHr(m.maxHr)
    case 'export': return share()
    case 'wipe': await journal.wipe(); tiles.wipe(); return health.wipe()
    case 'track': return health.track(m.date, m.session, m.ask)
    case 'saveJournal': return journal.save(m.day)
    case 'savePrefs': return journal.savePrefs(m.prefs)
    case 'tile': return tiles.tile(m.z, m.x, m.y)
    case 'pickFiles': return picked.pick()
    case 'readFile': return picked.read(m.file, m.from, m.to)
    case 'dropFiles': return picked.drop(m.files)
    case 'addSessions': return imports.add(m.list)
    case 'sessionsDone': return health.imported()
    case 'sessions': return imports.summary()
    case 'forgetSessions': await imports.forget(); return health.imported()
    case 'route': return route(m.route)
    case 'swipe': return swipe(m.back)
    case 'haptic': return void (m.style === 'success' ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success) : m.style === 'soft' ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light) : Haptics.selectionAsync())
  }
}

function Shell() {
  const web = useRef<WebView<object>>(null), route = useRef('home'), inset = useSafeAreaInsets(), [uri, setUri] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [back, setBack] = useState(true)
  const send = useCallback((m: Reply | Event) => { web.current?.injectJavaScript(`window.KonturReceive&&window.KonturReceive(${JSON.stringify(m)});true;`) }, [])

  // Files that another app hands over wait until the page can take them
  const files = useRef<{ ready: boolean; wait: PickedFile[] }>({ ready: false, wait: [] })
  const hand = useCallback((l: PickedFile[]) => { const q = files.current; q.wait.push(...l); if (q.ready && q.wait.length) { send({ event: 'files', data: q.wait }); q.wait = [] } }, [send])
  useEffect(() => {
    const got = (url?: string | null) => { const f = url ? picked.received(url) : null; if (f) hand([f]) }
    void Linking.getInitialURL().then(got, () => {}); const l = Linking.addEventListener('url', e => got(e.url)); return () => l.remove()
  }, [hand])
  useEffect(() => { Asset.fromModule(ui).downloadAsync().then(a => setUri(a.localUri), e => setError(String(e?.message ?? e))) }, [])
  useEffect(() => health.onChange(async w => { try { send({ event: w, data: await health.status() }) } catch { /* the next event carries the state */ } }), [send])
  useEffect(() => {
    // The page says when it is painted. If it never does, the splash screen must not stay forever.
    const late = setTimeout(() => void SplashScreen.hideAsync(), 6000)
    void booted.then(() => { void health.sync(); watch() })
    const s = AppState.addEventListener('change', v => { if (v === 'active') void health.sync() }), t = setInterval(() => { if (AppState.currentState === 'active') void health.sync() }, 5 * 60_000)
    const b = BackHandler.addEventListener('hardwareBackPress', () => { if (route.current === 'home') return false; web.current?.injectJavaScript('history.back();true;'); return true })
    return () => { s.remove(); b.remove(); clearInterval(t); clearTimeout(late) }
  }, [])

  const onMessage = async (e: WebViewMessageEvent) => {
    let m: Envelope
    try { m = JSON.parse(e.nativeEvent.data) } catch { return }
    if (m.type === 'ready') { files.current.ready = true; hand([]) }
    try { send({ id: m.id, ok: true, data: (await answer(m, r => { route.current = r }, setBack)) ?? null }) } catch (x) { send({ id: m.id, ok: false, error: x instanceof Error ? x.message : String(x) }) }
  }
  if (error) return <View style={s.center}><Text style={s.text}>Kontur could not start: {error}</Text></View>
  if (!uri) return <View style={s.fill} />
  return <WebView<object> ref={web} source={{ uri }} style={s.fill} containerStyle={s.fill} originWhitelist={['file://*']} allowFileAccess domStorageEnabled javaScriptEnabled
    injectedJavaScriptBeforeContentLoaded={`window.KonturHost={platform:'${Platform.OS}'};document.documentElement.style.setProperty('--sat','${inset.top}px');document.documentElement.style.setProperty('--sab','${inset.bottom}px');true;`}
    onMessage={onMessage} overScrollMode="never" setBuiltInZoomControls={false} textZoom={100}
    allowsBackForwardNavigationGestures={back} contentInsetAdjustmentBehavior="never" automaticallyAdjustContentInsets={false} allowingReadAccessToURL={uri.slice(0, uri.lastIndexOf('/') + 1)} allowsLinkPreview={false} dataDetectorTypes="none" decelerationRate="normal" webviewDebuggingEnabled={__DEV__}
    onShouldStartLoadWithRequest={r => { if (r.url.startsWith('file:') && r.url.split('#')[0].endsWith(uri.slice(uri.lastIndexOf('/')))) return true; if (/^https:/.test(r.url)) void Linking.openURL(r.url); return false }}
    onRenderProcessGone={() => web.current?.reload()} onContentProcessDidTerminate={() => web.current?.reload()} />
}
export default function App() { return <SafeAreaProvider style={s.fill}><StatusBar style="light" /><Shell /></SafeAreaProvider> }
const s = StyleSheet.create({ fill: { flex: 1, backgroundColor: '#000' }, center: { flex: 1, backgroundColor: '#000', justifyContent: 'center', padding: 28 }, text: { color: '#EFF1FA', fontSize: 16 } })
