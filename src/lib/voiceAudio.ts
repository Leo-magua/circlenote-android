export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const ratio = sampleRate / 16000
  const length = Math.floor(samples.length / ratio)
  const buffer = new ArrayBuffer(44 + length * 2), view = new DataView(buffer)
  const text = (offset: number, value: string) => { [...value].forEach((char,i)=>view.setUint8(offset+i,char.charCodeAt(0))) }
  text(0,'RIFF'); view.setUint32(4,36+length*2,true); text(8,'WAVE'); text(12,'fmt ')
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true)
  view.setUint32(24,16000,true); view.setUint32(28,32000,true); view.setUint16(32,2,true); view.setUint16(34,16,true)
  text(36,'data'); view.setUint32(40,length*2,true)
  for(let i=0;i<length;i++) {
    const from=Math.floor(i*ratio), to=Math.min(samples.length,Math.max(from+1,Math.floor((i+1)*ratio)))
    let sample=0; for(let j=from;j<to;j++) sample+=samples[j]
    sample=Math.max(-1,Math.min(1,sample/(to-from)))
    view.setInt16(44+i*2,sample<0?sample*32768:sample*32767,true)
  }
  return new Blob([buffer],{type:'audio/wav'})
}

export async function audioFileToWav(file: File): Promise<Blob> {
  if(file.size>25*1024*1024) throw new Error('音频文件不能超过 25 MB。')
  const context=new AudioContext()
  try {
    const decoded=await context.decodeAudioData(await file.arrayBuffer())
    if(decoded.duration>60) throw new Error('请使用 60 秒以内的录音。')
    const mono=new Float32Array(decoded.length)
    for(let channel=0;channel<decoded.numberOfChannels;channel++) {
      const values=decoded.getChannelData(channel)
      for(let i=0;i<mono.length;i++) mono[i]+=values[i]/decoded.numberOfChannels
    }
    return encodeWav(mono,decoded.sampleRate)
  } finally { await context.close() }
}
