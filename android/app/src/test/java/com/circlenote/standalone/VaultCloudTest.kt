package com.circlenote.standalone

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class VaultCloudTest {
    @Test fun vaultSourceValidatesHttpsAndPreservesGitHubCompatibility() {
        val gh = ProjectSource("sample/notes", "main", "projects", "Notes")
        assertFalse(gh.isVault)
        assertEquals(gh, ProjectSource.parse(gh.json()))

        val vault = ProjectSource.parse(JSONObject()
            .put("provider", "vault")
            .put("endpoint", "https://vault.example.test/circlenote-vault/")
            .put("folder", "work")
            .put("label", "阿里云私有库")
            .put("autoSync", true))
        assertTrue(vault.isVault)
        assertTrue(vault.autoSync)
        assertEquals("https://vault.example.test/circlenote-vault", vault.endpoint)
        assertEquals("work/", vault.prefix)
        assertEquals(vault, ProjectSource.parse(vault.json()))
        assertNotEquals(gh.id, vault.id)

        // Cleartext HTTP and embedded credentials must be rejected
        assertThrows(IllegalArgumentException::class.java) {
            normalizeVaultEndpoint("http://vault.example.test/circlenote-vault")
        }
        assertThrows(IllegalArgumentException::class.java) {
            normalizeVaultEndpoint("https://user:pass@vault.example.test/circlenote-vault")
        }
        assertThrows(IllegalArgumentException::class.java) {
            normalizeVaultEndpoint("https://vault.example.test/circlenote-vault?token=1")
        }
    }

    @Test fun vaultCloudIncrementalSyncCrudAndAnnotations() {
        val source = ProjectSource.parse(JSONObject()
            .put("provider", "vault")
            .put("endpoint", "https://vault.example.test/circlenote-vault")
            .put("folder", "work")
            .put("label", "私有云")
            .put("autoSync", true))

        val files = mutableMapOf<String, String>()
        var annotations = JSONArray()
        var rev = 0
        var head = "0000000000000000000000000000000000000001"

        val vault = VaultCloud({ method, route, body ->
            when {
                method == "GET" && route.startsWith("index") -> {
                    if (route.contains("knownHead=$head")) {
                        JSONObject().put("headSha", head).put("changed", false).toString()
                    } else {
                        val arr = JSONArray()
                        for ((k, v) in files) {
                            arr.put(JSONObject().put("path", k.removePrefix("work/")).put("sha", blobId(v)).put("size", v.toByteArray().size))
                        }
                        JSONObject().put("headSha", head).put("changed", true).put("files", arr)
                            .put("annotationPaths", if (annotations.length() > 0) JSONArray().put("plan.md") else JSONArray())
                            .toString()
                    }
                }
                method == "GET" && route.startsWith("file?path=") -> {
                    val path = java.net.URLDecoder.decode(route.removePrefix("file?path="), "UTF-8")
                    val content = files[path] ?: throw ProjectNotFound("missing")
                    JSONObject().put("path", path).put("content", content).put("sha", blobId(content)).toString()
                }
                method == "PUT" && route == "file" -> {
                    val obj = JSONObject(body!!)
                    val path = obj.getString("path")
                    val content = obj.getString("content")
                    val expected = if (obj.has("expectedSha")) obj.getString("expectedSha") else null
                    if (expected == null) {
                        if (files.containsKey(path)) throw ProjectConflict("exists")
                    } else {
                        val cur = files[path] ?: throw ProjectNotFound("missing")
                        if (blobId(cur) != expected) throw ProjectConflict("conflict")
                    }
                    files[path] = content
                    head = blobId(content)
                    JSONObject().put("path", path).put("sha", blobId(content)).put("commit", head).toString()
                }
                method == "DELETE" && route == "file" -> {
                    val obj = JSONObject(body!!)
                    val path = obj.getString("path")
                    val cur = files[path] ?: throw ProjectNotFound("missing")
                    if (blobId(cur) != obj.getString("expectedSha")) throw ProjectConflict("conflict")
                    files.remove(path)
                    head = "0000000000000000000000000000000000000099"
                    JSONObject().put("deleted", true).put("commit", head).toString()
                }
                method == "GET" && route.startsWith("annotations?path=") -> {
                    JSONObject().put("sha", if (annotations.length() > 0) "a".repeat(40) else JSONObject.NULL)
                        .put("revision", rev).put("annotations", annotations).toString()
                }
                method == "POST" && route == "annotations" -> {
                    val obj = JSONObject(body!!)
                    val changes = obj.getJSONArray("changes")
                    val out = JSONArray()
                    for (i in 0 until changes.length()) {
                        val v = changes.getJSONObject(i).optJSONObject("value")
                        if (v != null) out.put(v)
                    }
                    annotations = out
                    rev++
                    JSONObject().put("sha", if (annotations.length() > 0) "b".repeat(40) else JSONObject.NULL)
                        .put("revision", rev).put("annotations", annotations).toString()
                }
                else -> error("Unexpected $method $route")
            }
        }, source)

        val created = vault.create(ProjectFile("plan.md", "# 计划\n"))
        assertEquals("# 计划\n", created.html)
        assertTrue(files.containsKey("work/plan.md"))

        val idx1 = vault.syncIndex(null)
        assertTrue(idx1.changed)
        assertEquals(listOf("plan.md"), idx1.entries.map { it.path })
        assertFalse(vault.syncIndex(idx1.headSha).changed)

        val updated = vault.update(ProjectFile("plan.md", "# 计划\n\n更新\n"), created.sha)
        assertEquals("# 计划\n\n更新\n", updated.html)
        assertThrows(ProjectConflict::class.java) { vault.update(ProjectFile("plan.md", "stale"), created.sha) }

        val ann = vault.writeAnnotations("plan.md", JSONArray().put(
            JSONObject().put("id", "c1").put("value", JSONObject().put("id", "c1").put("quote", "计划").put("text", "OK"))
        ))
        assertEquals(1, ann.annotations.length())
        assertEquals(1, vault.readAnnotations("plan.md").annotations.length())

        val commit = vault.delete("plan.md", updated.sha)
        assertEquals("0000000000000000000000000000000000000099", commit)
        assertTrue(files.isEmpty())
    }
}
