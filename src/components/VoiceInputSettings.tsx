import { useState } from 'react'
import { setVoiceInputVisible, useVoiceInputVisible } from '../lib/voicePreferences'
export default function VoiceInputSettings() {
  const visible = useVoiceInputVisible(), [error, setError] = useState('')
  return <section className="selection-settings" aria-label="语音输入设置"><h2>语音输入</h2>
    <label className="voice-visibility-setting"><input type="checkbox" checked={visible} onChange={event => {
      try { setVoiceInputVisible(event.target.checked); setError('') } catch { setError('无法保存语音按钮设置，请重试。') }
    }}/>显示 IR 语音输入按钮</label>
    <p>默认隐藏阅读、编辑和 AI 对话中的悬浮麦克风。可直接使用输入法的语音输入；需要应用内语音手势时再开启。</p>
    {error && <p role="alert">{error}</p>}
  </section>
}
