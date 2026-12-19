package com.circlenote.standalone

import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.security.MessageDigest

/** Shared by the UI and Hermes. Never overwrites an existing note. */
class NotebookFiles(private val root: File) {
    companion object { val lock = Any() }
    private fun file(path: String): File {
        require(root.isDirectory) { "请先打开本地笔记本" }
        require(path.isNotBlank() && path.length < 1024 && !path.contains('\\') && path.none { it.code < 32 } && path.split('/').none { it.isBlank() || it.startsWith('.') }) { "无效的笔记路径" }
        val target = File(root, path).canonicalFile
        require(target.path.startsWith(root.canonicalPath + File.separator) && target.extension.lowercase() in setOf("html", "md", "markdown", "txt")) { "仅支持笔记本内的 HTML、Markdown 和 TXT 文件" }
        return target
    }
    private fun history(path: String): File {
        val hash=MessageDigest.getInstance("SHA-256").digest(path.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it.toInt() and 255) }
        return File(root,".circlenote-history/$hash")
    }
    fun create(path: String, content: String): JSONObject = synchronized(lock) {
        val target = file(path)
        require(content.toByteArray(Charsets.UTF_8).size <= 8 * 1024 * 1024) { "笔记超过 8 MB" }
        target.parentFile!!.mkdirs()
        require(target.createNewFile()) { "同名笔记已存在，请换一个名称" }
        try { target.writeText(content) } catch (e: Exception) { target.delete(); throw e }
        JSONObject().put("path", path).put("saved", true)
    }
    fun delete(path: String, expectedContent: String): JSONObject = synchronized(lock) {
        val target = file(path)
        require(target.isFile && target.length() <= 8 * 1024 * 1024) { "笔记不存在或不可删除" }
        require(target.readText() == expectedContent) { "笔记已变化，请重新打开后删除" }
        val id = UUID.randomUUID().toString()
        val trash = File(root, ".circlenote-trash/$id").apply { mkdirs() }
        File(trash, "receipt.json").writeText(JSONObject().put("path", path).toString())
        val oldHistory=history(path);val backupHistory=File(trash,"history")
        if(oldHistory.exists())require(oldHistory.renameTo(backupHistory)) { "历史备份失败，未删除文件" }
        if(!target.renameTo(File(trash,"content"))){if(backupHistory.exists())check(backupHistory.renameTo(oldHistory));throw IllegalArgumentException("删除失败，原文件保留") }
        PhoneBridgeService.deleted(target)
        JSONObject().put("deleted", true).put("receipt", id).put("path", path)
    }
    fun restore(receipt: String): JSONObject = synchronized(lock) {
        require(Regex("[a-f0-9-]{36}").matches(receipt)) { "无效的删除记录" }
        val trash = File(root, ".circlenote-trash/$receipt")
        val path = JSONObject(File(trash, "receipt.json").readText()).getString("path")
        val target = file(path)
        require(!target.exists()) { "已有同名笔记，未覆盖；删除备份仍保留" }
        val backupHistory=File(trash,"history");val oldHistory=history(path)
        if(backupHistory.exists()){require(!oldHistory.exists()) { "已有同名历史记录，备份仍保留" };oldHistory.parentFile!!.mkdirs();require(backupHistory.renameTo(oldHistory)) { "历史恢复失败，备份仍保留" }}
        if(!File(trash,"content").renameTo(target)){if(oldHistory.exists())check(oldHistory.renameTo(backupHistory));throw IllegalArgumentException("恢复失败，删除备份仍保留") }
        trash.deleteRecursively()
        JSONObject().put("restored", true).put("path", path)
    }
}
