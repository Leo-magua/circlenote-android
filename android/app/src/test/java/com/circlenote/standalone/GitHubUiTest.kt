package com.circlenote.standalone

import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.URL
import org.junit.Assert.*
import org.junit.Test

class GitHubUiTest {
    private class Reply(url: URL, val code: Int, val data: ByteArray) : HttpURLConnection(url) {
        var closed = false
        override fun getResponseCode() = code
        override fun getInputStream() = ByteArrayInputStream(data)
        override fun connect() = Unit
        override fun disconnect() { closed = true }
        override fun usingProxy() = false
    }

    @Test fun rawBytesAndCredentialsStayOnFixedApi() {
        val body = byteArrayOf(0, 1, -2)
        val file = "a".repeat(64) + ".bin"
        lateinit var reply: Reply
        val result = githubUi(33, file, "local-test", "example/updates") { Reply(it, 200, body).also { r -> reply = r } }
        assertArrayEquals(body, result)
        assertEquals("https://api.github.com/repos/example/updates/contents/33/$file?ref=ui-updates", reply.url.toString())
        assertFalse(reply.instanceFollowRedirects)
        assertEquals("Bearer local-test", reply.getRequestProperty("Authorization"))
        assertEquals("application/vnd.github.raw+json", reply.getRequestProperty("Accept"))
        assertTrue(reply.closed)
    }

    @Test fun onlyManifestAndContentAddressesAreAllowed() {
        for (name in listOf("../latest.json", "latest.json?ref=main", "x.bin", "https://example.com/")) {
            assertThrows(IllegalArgumentException::class.java) {
                githubUi(33, name, "test", "example/updates") { error("No connection expected") }
            }
        }
        assertThrows(IllegalArgumentException::class.java) {
            githubUi(33, "latest.json", "test", "example/updates") { Reply(it, 200, ByteArray(MAX_MANIFEST + 1)) }
        }
    }

    @Test fun redirectsAndMissingPermissionsNeverYieldUpdateBytes() {
        for (code in listOf(301, 302, 401, 403, 404, 429, 500)) {
            val error = assertThrows(GitHubUiError::class.java) {
                githubUi(33, "latest.json", "test", "example/updates") { Reply(it, code, byteArrayOf()) }
            }
            assertEquals(code, error.code)
        }
    }
}
