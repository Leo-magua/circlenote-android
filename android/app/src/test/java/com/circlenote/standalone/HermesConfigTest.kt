package com.circlenote.standalone
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
class HermesConfigTest {
    @Test fun presetKeepsKeyOnBlankUpdateWithoutReturningItInMetadata() {
        val first=HermesConfig.normalize(JSONObject().put("provider","stepfun").put("apiKey","qa-only-key-123"),null)
        val next=HermesConfig.normalize(JSONObject().put("provider","stepfun").put("apiKey",""),first)
        assertEquals("qa-only-key-123",next.getString("apiKey"))
        val public=HermesConfig.metadata(next);assertTrue(public.getBoolean("keyConfigured"));assertFalse(public.has("apiKey"));assertFalse(public.toString().contains("qa-only"))
    }
    @Test fun differentProviderDoesNotReusePreviousCredential() {
        val first=HermesConfig.normalize(JSONObject().put("apiKey","qa-only-key-123"),null)
        val next=HermesConfig.normalize(JSONObject().put("provider","deepseek"),first)
        assertEquals("",next.getString("apiKey"));assertEquals("https://api.deepseek.com",next.getString("base"))
    }
    @Test fun arbitraryEndpointCannotRedirectKeys() {
        val cfg=HermesConfig.normalize(JSONObject().put("provider","stepfun").put("base","https://attacker.invalid"),null)
        assertEquals("https://api.stepfun.com/v1",cfg.getString("base"))
    }
    @Test fun unsafeModelOrKeyAndUnknownProviderAreRejected() {
        for (bad in listOf(JSONObject().put("provider","other"),JSONObject().put("model","bad\nmodel"),JSONObject().put("apiKey","bad\r\nkey"))) {
            try { HermesConfig.normalize(bad,null);fail() } catch (_:IllegalArgumentException) {}
        }
    }
    @Test fun codexCannotAccidentallyUseHermesKeyAndOversizedContextIsRejected() {
        for (bad in listOf(JSONObject().put("provider","codex"),JSONObject().put("provider","hermes").put("content","x".repeat(240001)))) {
            try { HermesConfig.validateBody(bad);fail() } catch (_:IllegalArgumentException) {}
        }
    }
    @Test fun emptyNoteStillAllowsQuestionWithHistory() {
        val body=JSONObject().put("provider","hermes").put("content","").put("messages",org.json.JSONArray().put(JSONObject().put("role","user").put("content","你好")))
        assertSame(body,HermesConfig.validateBody(body))
    }
    @Test fun modelSwitchKeepsOwnCredentialWhileChangingOnlyModel() {
        val old=HermesConfig.normalize(JSONObject().put("apiKey","fixture-own-key").put("model","step-5-preview"),null)
        val next=HermesConfig.normalize(JSONObject().put("apiKey","").put("model","step-3.5-flash"),old)
        assertEquals("fixture-own-key",next.getString("apiKey"));assertEquals("step-3.5-flash",next.getString("model"));assertFalse(HermesConfig.metadata(next).has("apiKey"))
    }
    @Test fun historyLimitMatchesFrontendAndLargerHistoryIsRejected(){
        val messages=org.json.JSONArray();repeat(36){messages.put(JSONObject().put("role","user").put("content","test"))}
        val body=JSONObject().put("provider","hermes").put("content","").put("messages",messages)
        assertSame(body,HermesConfig.validateBody(body));messages.put(JSONObject())
        try{HermesConfig.validateBody(body);fail("oversized history accepted")}catch(_:IllegalArgumentException){}
    }
    @Test fun largeHtmlRevisionSourceIsAcceptedWithinBodyBudget() {
        val messages = org.json.JSONArray().put(JSONObject().put("role", "user").put("content", "修改这一段"))
        val ok = JSONObject().put("provider", "hermes").put("content", "x".repeat(80000)).put("messages", messages)
            .put("revisionSource", JSONObject().put("format", ".html").put("content", "<p>" + "a".repeat(350000) + "</p>"))
        assertSame(ok, HermesConfig.validateBody(ok))
        val tooBig = JSONObject().put("provider", "hermes").put("content", "").put("messages", messages)
            .put("revisionSource", JSONObject().put("format", ".html").put("content", "a".repeat(1500001)))
        try { HermesConfig.validateBody(tooBig); fail("oversized body accepted") } catch (_: IllegalArgumentException) {}
    }

}
