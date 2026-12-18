package com.circlenote.standalone

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.StringReader

class CloudProtocolTest {
    private fun config(provider: String = "stepfun") = CloudProtocol.normalize(JSONObject().put("provider", provider).put("apiKey", "test-only-key"), null)
    @Test fun stepUsesOfficialSseAndCorrectAudioEnvelope() {
        val cfg = config().put("hotwords", "CircleNote\nCogniHub\nCircleNote")
        assertEquals("https://api.stepfun.com/v1/audio/asr/sse", CloudProtocol.endpoint(cfg))
        assertEquals("Bearer test-only-key", CloudProtocol.headers(cfg)["Authorization"])
        val audio = CloudProtocol.body(cfg, "YXVkaW8=").getJSONObject("audio")
        assertEquals("YXVkaW8=", audio.getString("data"))
        assertEquals("wav", audio.getJSONObject("input").getJSONObject("format").getString("type"))
        val tx = audio.getJSONObject("input").getJSONObject("transcription")
        assertEquals("[\"CircleNote\",\"CogniHub\"]", tx.getJSONArray("hotwords").toString())
        assertEquals("stepaudio-3-asr-max", tx.getString("model")); assertFalse(tx.has("prompt"))
    }
    @Test fun legacyDefaultUpgradesWhileCustomModelAndCredentialsRemain() {
        val old = config().put("model", "step-asr")
        assertEquals("stepaudio-3-asr-max", CloudProtocol.upgrade(old).getString("model"))
        assertEquals("stepaudio-3-asr-max", CloudProtocol.metadata(old).getString("model"))
        assertEquals("test-only-key", CloudProtocol.upgrade(old).getString("apiKey"))
        assertEquals("stepaudio-2.5-asr", CloudProtocol.upgrade(config().put("model", "stepaudio-2.5-asr")).getString("model"))
    }
    @Test fun blankKeyPreservesSameRegionButDoesNotCrossRegions() {
        val old = config()
        assertEquals("test-only-key", CloudProtocol.normalize(JSONObject().put("provider", "stepfun"), old).getString("apiKey"))
        assertEquals("", CloudProtocol.normalize(JSONObject().put("provider", "stepfun").put("region", "global"), old).getString("apiKey"))
    }
    @Test fun metadataNeverContainsCredentials() {
        val out = CloudProtocol.metadata(config().put("accessKey", "test-only-access"))
        assertFalse(out.has("apiKey")); assertFalse(out.has("accessKey")); assertTrue(out.getBoolean("keyConfigured"))
        assertFalse(out.toString().contains("test-only"))
    }
    @Test fun volcHasBusinessHeadersAndSerializedHotwords() {
        val cfg = config("volcengine").put("hotwords", "火山引擎\nCircleNote")
        val headers = CloudProtocol.headers(cfg)
        assertEquals("volc.bigasr.auc_turbo", headers["X-Api-Resource-Id"]); assertEquals("-1", headers["X-Api-Sequence"])
        assertFalse(headers.containsKey("Authorization"))
        val corpus = CloudProtocol.body(cfg, "data").getJSONObject("request").getJSONObject("corpus")
        assertEquals("火山引擎", JSONObject(corpus.getString("context")).getJSONArray("hotwords").getJSONObject(0).getString("word"))
    }
    @Test fun legacyVolcCredentialsDoNotUseNewApiKeyHeader() {
        val cfg = config("volcengine").put("authMode", "appAccess").put("appId", "123").put("accessKey", "test-access")
        assertEquals("123", CloudProtocol.headers(cfg)["X-Api-App-Key"])
        assertFalse(CloudProtocol.headers(cfg).containsKey("X-Api-Key"))
    }
    @Test fun sseRequiresFinalAndDoesNotCommitPartialDelta() {
        assertEquals("final", CloudProtocol.parseStep(StringReader("data: {\"type\":\"transcript.text.delta\",\"delta\":\"old\"}\r\n\r\ndata: {\"type\":\"transcript.text.done\",\"text\":\"final\"}\r\n\r\n")))
        try { CloudProtocol.parseStep(StringReader("data: {\"type\":\"transcript.text.delta\",\"delta\":\"partial\"}\n\n")); fail("must not accept partial") } catch (_: IllegalArgumentException) { }
    }
    @Test fun sseProviderErrorIsSanitized() {
        try { CloudProtocol.parseStep(StringReader("data: {\"type\":\"error\",\"message\":\"private-echo\"}\n\n")); fail("must fail") }
        catch (error: IllegalArgumentException) { assertFalse(error.message!!.contains("private-echo")) }
    }
    @Test fun volcChecksBusinessCodeEvenWhenTransportSucceeded() {
        assertEquals("识别成功", CloudProtocol.parseVolc("20000000", "{\"result\":{\"text\":\"识别成功\"}}"))
        for (code in listOf(null, "45000001", "20000003")) try { CloudProtocol.parseVolc(code, "{\"result\":{\"text\":\"must not use\"}}"); fail("must fail") } catch (_: IllegalArgumentException) { }
    }
    @Test fun invalidCredentialsCannotInjectHeaders() {
        try { CloudProtocol.normalize(JSONObject().put("provider", "stepfun").put("apiKey", "bad\nkey"), null); fail("must fail") } catch (_: IllegalArgumentException) { }
    }
}
