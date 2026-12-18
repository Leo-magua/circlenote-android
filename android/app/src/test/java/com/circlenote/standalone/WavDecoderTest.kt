package com.circlenote.standalone
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.*
import org.junit.Test
class WavDecoderTest {
    private fun wav(rate: Int = 16000, channels: Int = 1): ByteArray {
        val samples = shortArrayOf(0, 16384, -16384, 0, 0, 0)
        val bytes = ByteArray(44 + samples.size * 2)
        val b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(bytes.size - 8).put("WAVEfmt ".toByteArray()).putInt(16)
        b.putShort(1).putShort(channels.toShort()).putInt(rate).putInt(rate * channels * 2).putShort((channels * 2).toShort()).putShort(16)
        b.put("data".toByteArray()).putInt(samples.size * 2); samples.forEach { b.putShort(it) }
        return bytes
    }
    @Test fun decodesPcmWithoutChangingAmplitude() { val data=WavDecoder.decode(wav()); assertEquals(6, data.size); assertEquals(0.5f,data[1],0.0001f); assertEquals(-0.5f,data[2],0.0001f) }
    @Test fun resamples48kToModelRate() { assertEquals(2,WavDecoder.decode(wav(48000)).size) }
    @Test fun mixesStereo() { assertEquals(0.25f,WavDecoder.decode(wav(channels=2))[0],0.0001f) }
    @Test(expected=IllegalArgumentException::class) fun rejectsTruncatedAudio() { WavDecoder.decode(wav().copyOf(46)) }
    @Test(expected=IllegalArgumentException::class) fun rejectsNegativeChunkLength() { val w=wav(); ByteBuffer.wrap(w).order(ByteOrder.LITTLE_ENDIAN).putInt(40,-1); WavDecoder.decode(w) }
    @Test(expected=IllegalArgumentException::class) fun rejectsZeroChannels() { WavDecoder.decode(wav(channels=0)) }
}
