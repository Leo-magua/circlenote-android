package com.circlenote.standalone
import java.io.ByteArrayInputStream
import java.io.DataInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
/** Extracted from CogniHub's VoiceAsrPlugin; bounded WAV input for local inference. */
object WavDecoder {
    private const val SAMPLE_RATE = 16000
    fun decode(wav: ByteArray): FloatArray {
        if (wav.size < 44) throw IllegalArgumentException("wav too short (${wav.size} bytes)")
        val bb = ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN)
        val riff = String(wav, 0, 4)
        val wave = String(wav, 8, 4)
        if (riff != "RIFF" || wave != "WAVE") {
            throw IllegalArgumentException("not a RIFF/WAVE file")
        }
        // Walk chunks to find 'fmt ' and 'data'
        var offset = 12
        var fmtFound = false
        var audioFormat = 1
        var numChannels = 1
        var sampleRate = SAMPLE_RATE
        var bitsPerSample = 16
        var dataOffset = -1
        var dataSize = -1
        while (offset + 8 <= wav.size) {
            val id = String(wav, offset, 4)
            val size = bb.getInt(offset + 4)
            val payload = offset + 8
            if (size < 0 || size > wav.size - payload) throw IllegalArgumentException("truncated WAV chunk")
            when (id) {
                "fmt " -> {
                    if (size < 16) throw IllegalArgumentException("invalid WAV format")
                    audioFormat = bb.getShort(payload).toInt() and 0xFFFF
                    numChannels = bb.getShort(payload + 2).toInt() and 0xFFFF
                    sampleRate = bb.getInt(payload + 4)
                    bitsPerSample = bb.getShort(payload + 14).toInt() and 0xFFFF
                    fmtFound = true
                }
                "data" -> {
                    dataOffset = payload
                    dataSize = size
                }
            }
            offset = payload + size + (size and 1) // pad to even
            if (fmtFound && dataOffset >= 0) break
        }
        if (!fmtFound || dataOffset < 0 || dataSize <= 0) {
            throw IllegalArgumentException("malformed wav: fmt/data not found")
        }
        if (audioFormat != 1 && audioFormat != 3) {
            throw IllegalArgumentException("unsupported audioFormat=$audioFormat (need PCM or float)")
        }
        if (numChannels !in 1..8 || sampleRate !in 8000..192000 || bitsPerSample !in listOf(8,16,24,32)) throw IllegalArgumentException("invalid WAV parameters")
        val frameBytes = numChannels * (bitsPerSample / 8)
        val frameCount = dataSize / frameBytes
        val mono = FloatArray(frameCount)
        val dis = DataInputStream(ByteArrayInputStream(wav, dataOffset, dataSize))
        when (bitsPerSample) {
            16 -> {
                for (i in 0 until frameCount) {
                    var sum = 0
                    for (c in 0 until numChannels) {
                        val raw = dis.readShort().reverseBytes().toInt()
                        sum += raw
                    }
                    mono[i] = (sum.toFloat() / numChannels) / 32768f
                }
            }
            8 -> {
                for (i in 0 until frameCount) {
                    var sum = 0
                    for (c in 0 until numChannels) {
                        val raw = (dis.readUnsignedByte() - 128)
                        sum += raw
                    }
                    mono[i] = (sum.toFloat() / numChannels) / 128f
                }
            }
            32 -> {
                if (audioFormat == 3) {
                    // IEEE float
                    for (i in 0 until frameCount) {
                        var sum = 0f
                        for (c in 0 until numChannels) {
                            val raw = java.lang.Float.intBitsToFloat(dis.readInt().reverseBytes())
                            sum += raw
                        }
                        mono[i] = sum / numChannels
                    }
                } else {
                    for (i in 0 until frameCount) {
                        var sum = 0L
                        for (c in 0 until numChannels) {
                            val raw = dis.readInt().reverseBytes().toLong()
                            sum += raw
                        }
                        mono[i] = (sum.toFloat() / numChannels) / 2147483648f
                    }
                }
            }
            24 -> {
                for (i in 0 until frameCount) {
                    var sum = 0
                    for (c in 0 until numChannels) {
                        val b0 = dis.readUnsignedByte()
                        val b1 = dis.readUnsignedByte()
                        val b2 = dis.readUnsignedByte()
                        var raw = (b0) or (b1 shl 8) or (b2 shl 16)
                        if (raw and 0x800000 != 0) raw = raw or 0xFF_000000.toInt()
                        sum += raw
                    }
                    mono[i] = (sum.toFloat() / numChannels) / 8388608f
                }
            }
            else -> throw IllegalArgumentException("unsupported bitsPerSample=$bitsPerSample")
        }
        return if (sampleRate == SAMPLE_RATE) mono else linearResample(mono, sampleRate, SAMPLE_RATE)
    }

    private fun linearResample(input: FloatArray, fromRate: Int, toRate: Int): FloatArray {
        if (fromRate == toRate) return input
        val ratio = fromRate.toDouble() / toRate
        val outLen = (input.size / ratio).toInt()
        val out = FloatArray(outLen)
        for (i in 0 until outLen) {
            val srcIdx = i * ratio
            val i0 = srcIdx.toInt().coerceAtMost(input.size - 1)
            val i1 = (i0 + 1).coerceAtMost(input.size - 1)
            val frac = (srcIdx - i0).toFloat()
            out[i] = input[i0] * (1 - frac) + input[i1] * frac
        }
        return out
    }

    private fun Short.reverseBytes(): Short {
        val v = this.toInt() and 0xFFFF
        return (((v ushr 8) and 0xFF) or ((v and 0xFF) shl 8)).toShort()
    }

    private fun Int.reverseBytes(): Int {
        return ((this ushr 24) and 0xFF) or
            (((this ushr 16) and 0xFF) shl 8) or
            (((this ushr 8) and 0xFF) shl 16) or
            ((this and 0xFF) shl 24)
    }
}
