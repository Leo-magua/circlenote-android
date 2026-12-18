import { useEffect, useState } from 'react'
import { CloudAsr, cloudConfigured } from '../lib/cloudVoice'
import type { CloudProvider, CloudSettings } from '../lib/cloudVoice'

export default function CloudVoiceSettings() {
  const [settings, setSettings] = useState<CloudSettings | null>(null)
  const [provider, setProvider] = useState<CloudProvider>('stepfun')
  const [region, setRegion] = useState<'cn' | 'global'>('cn')
  const [model, setModel] = useState('stepaudio-3-asr-max')
  const [authMode, setAuth] = useState<'apiKey' | 'appAccess'>('apiKey')
  const [appId, setAppId] = useState(''), [apiKey, setKey] = useState(''), [accessKey, setAccess] = useState('')
  const [hotwords, setHotwords] = useState(''), [message, setMessage] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  function fill(next: CloudSettings, target: CloudProvider) {
    const cfg = next.profiles[target]
    setProvider(target); setRegion(cfg.region); setModel(cfg.model); setAuth(cfg.authMode)
    setAppId(cfg.appId); setHotwords(cfg.hotwords); setKey(''); setAccess('')
  }
  useEffect(() => {
    let live = true
    CloudAsr.getSettings().then(next => { if (live) { setSettings(next); fill(next, next.active) } }).catch(() => { if (live) setError('无法读取语音设置，请返回后重试。') })
    return () => { live = false }
  }, [])
  async function save() {
    setBusy(true); setMessage(''); setError('')
    try {
      const next = await CloudAsr.saveSettings({provider, region, model, authMode, appId, apiKey, accessKey, hotwords})
      setSettings(next); fill(next, provider); setMessage('已保存。回到笔记按住麦克风说话，语音白板会分段显示识别结果。')
    } catch (e) { setError(e instanceof Error ? e.message : '保存失败。') }
    finally { setBusy(false) }
  }
  async function clear() {
    setBusy(true); setMessage(''); setError('')
    try { const next = await CloudAsr.clearCredentials({provider}); setSettings(next); fill(next, provider); setMessage('该服务凭证已清除。') }
    catch { setError('清除失败，请重试。') }
    finally { setBusy(false) }
  }
  const cfg = settings?.profiles[provider], legacy = provider === 'volcengine' && authMode === 'appAccess'
  return <section className="cloud-voice-settings" aria-label="云端语音设置">
    <h2>云端语音</h2><p>按住麦克风说话，录音与术语会分段交给所选服务，文字显示在语音白板。普通松手后可在气泡中编辑；上滑或左滑放入对话或批注，不自动发送。</p>
    <fieldset disabled={busy || !settings}>
      <label>服务商<select value={provider} onChange={e => { if (settings) fill(settings, e.target.value as CloudProvider); setMessage(''); setError('') }}><option value="stepfun">StepFun</option><option value="volcengine">火山引擎</option></select></label>
      {provider === 'stepfun' ? <><label>区域<select value={region} onChange={e => setRegion(e.target.value as 'cn' | 'global')}><option value="cn">国内 · api.stepfun.com</option><option value="global">国际 · api.stepfun.ai</option></select></label><label>识别模型<input type="text" value={model} maxLength={200} onChange={e => setModel(e.target.value)}/></label></> : <><label>凭证方式<select value={authMode} onChange={e => setAuth(e.target.value as 'apiKey' | 'appAccess')}><option value="apiKey">新版 API Key</option><option value="appAccess">App ID + Access Token</option></select></label><p>需开通豆包语音录音极速版 volc.bigasr.auc_turbo。</p></>}
      {legacy ? <><label>App ID<input type="text" value={appId} maxLength={200} onChange={e => setAppId(e.target.value)}/></label><label>Access Token<input type="password" autoComplete="new-password" value={accessKey} maxLength={4096} onChange={e => setAccess(e.target.value)} placeholder={cfg?.accessConfigured ? '已保存，留空保留' : '填写 Access Token'}/></label></> : <label>API Key<input type="password" autoComplete="new-password" value={apiKey} maxLength={4096} onChange={e => setKey(e.target.value)} placeholder={cfg?.keyConfigured ? '已保存，留空保留' : '填写服务商 API Key'}/></label>}
      <p>{cfg && cloudConfigured(cfg) ? '正在使用你保存的凭证，保存不代表鉴权成功。' : '此应用尚未配置完整凭证。'} Key 与旧应用、PC 设置独立。</p>
      <label>专有名词提示<textarea value={hotwords} onChange={e => setHotwords(e.target.value)} maxLength={1000} rows={4} placeholder={'每行一个，例如：\nCircleNote\nCogniHub\nHermes'}/></label>
      <p>最多 100 行 / 1000 字；是识别提示，不能保证纠正。更换 StepFun 区域需重新填写 Key。</p>
      <div className="form-actions"><button className="paper-button primary" onClick={() => void save()}>保存语音设置</button><button className="paper-button" onClick={() => void clear()}>{'清除该服务凭证'}</button></div>
    </fieldset>
    {error && <p className="voice-setting-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    <p>凭证在 Android 本机加密保存；识别需要联网和可用额度。本版本不安装本地语音模型，断网时仍可查看、编辑笔记。</p>
  </section>
}
