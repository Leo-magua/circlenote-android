package com.circlenote.standalone

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class CredentialIsolationTest {
    @Test fun modelsHaveNoDefaultCredential() {
        for (provider in HermesConfig.providers.keys) {
            val config = HermesConfig.defaults(provider)
            assertEquals("", config.getString("apiKey"))
            assertEquals("none", HermesConfig.metadata(config).getString("keySource"))
        }
    }

    @Test fun voiceProfilesStartEmpty() {
        for (provider in CloudProtocol.providers) {
            val meta = CloudProtocol.metadata(CloudProtocol.defaults(provider))
            assertFalse(meta.getBoolean("keyConfigured"))
            assertFalse(meta.getBoolean("accessConfigured"))
        }
    }

    @Test fun switchingServiceDoesNotTransferAKey() {
        val first = HermesConfig.defaults("stepfun").put("apiKey", java.util.UUID.randomUUID().toString())
        val next = HermesConfig.normalize(JSONObject().put("provider", "deepseek"), first)
        assertEquals("", next.getString("apiKey"))
    }

    @Test fun voiceMetadataOmitsBothSecrets() {
        val config = CloudProtocol.defaults("volcengine")
            .put("apiKey", java.util.UUID.randomUUID().toString())
            .put("accessKey", java.util.UUID.randomUUID().toString())
        val meta = CloudProtocol.metadata(config)
        assertFalse(meta.has("apiKey"))
        assertFalse(meta.has("accessKey"))
        assertTrue(meta.getBoolean("keyConfigured"))
        assertTrue(meta.getBoolean("accessConfigured"))
    }

    @Test fun clearingAKeyLeavesTheProfileUnconfigured() {
        val config = HermesConfig.defaults().put("apiKey", java.util.UUID.randomUUID().toString())
        assertTrue(HermesConfig.metadata(config).getBoolean("keyConfigured"))
        config.put("apiKey", "")
        assertFalse(HermesConfig.metadata(config).getBoolean("keyConfigured"))
    }
}
