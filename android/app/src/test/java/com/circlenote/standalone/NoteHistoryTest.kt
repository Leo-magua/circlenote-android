package com.circlenote.standalone
import java.io.File
import java.nio.file.Files
import java.util.UUID
import org.junit.Assert.*
import org.junit.Test

class NoteHistoryTest {
    private fun request()=UUID.randomUUID().toString().replace("-","")
    private fun writer(file:File,bytes:ByteArray) { file.parentFile!!.mkdirs();val tmp=File(file.path+".stage");tmp.writeBytes(bytes);check(tmp.renameTo(file)) }
    private fun store(root:File)=NoteHistory(root,::writer)
    private fun save(s:NoteHistory,expected:String?=null,parent:String?=expected,content:String="<p>新版</p>",request:String=request(),format:String=".html",expectedContent:String?=null)=s.save("note.md",request,expected,parent,content,format,"修改","{\"kind\":\"manual-edit\"}","# 原始笔记",".md",expectedContent)
    @Test fun savesOriginalAndNewContentAndReopensWithoutNetwork() {
        val root=Files.createTempDirectory("cn-history").toFile()
        try { val second=save(store(root));val s=store(root);val ledger=s.list("note.md");assertEquals(2,ledger.versions.size);assertEquals(second.id,ledger.currentId);val old=ledger.versions.first();assertEquals(".md",old.format);assertEquals("# 原始笔记",s.read("note.md",old.id).content);assertEquals("<p>新版</p>",s.read("note.md",second.id).content);assertEquals(old.id,second.parentId);assertEquals(1,s.listAll().size) }finally{root.deleteRecursively()}
    }
    @Test fun rollbackKeepsSnapshotIdentityAndNextEditIncrementsNumber() {
        val root=Files.createTempDirectory("cn-history").toFile()
        try { val s=store(root);val second=save(s);val old=s.list("note.md").versions.first();val rollback=request();s.activate("note.md",rollback,second.id,old.id);assertEquals(2,s.list("note.md").versions.size);assertEquals(old.id,s.list("note.md").currentId);val third=save(s,old.id,content="<p>继续修改</p>");assertEquals(3,third.number);assertEquals(old.id,third.parentId);s.activate("note.md",rollback,second.id,old.id);assertEquals(third.id,s.list("note.md").currentId) }finally{root.deleteRecursively()}
    }
    @Test fun identicalSaveIsIdempotentButStaleOrChangedRequestsFail() {
        val root=Files.createTempDirectory("cn-history").toFile()
        try { val s=store(root);val id=request();val v=save(s,request=id);assertEquals(v.id,save(s,request=id).id);assertEquals(2,s.list("note.md").versions.size);try {save(s,request=id,content="<p>不同内容</p>");fail("changed request accepted")}catch(_:IllegalArgumentException){};try {save(s);fail("stale accepted")}catch(_:IllegalArgumentException){};assertEquals(v.id,s.list("note.md").currentId) }finally{root.deleteRecursively()}
    }
    @Test fun rejectsTraversalCrossNoteAndCorruptVersionBeforeRollback() {
        val root=Files.createTempDirectory("cn-history").toFile()
        try { val s=store(root);val v=save(s);for(path in listOf("../note.md","/note.md",".hidden.md","folder/../note.md","a\\note.md")){try{s.list(path);fail(path)}catch(_:IllegalArgumentException){}};try{s.read("other.md",v.id);fail("wrong note accepted")}catch(_:IllegalArgumentException){};root.walkTopDown().first {it.name==v.id+".html"}.writeText("damaged");try{s.activate("note.md",request(),v.id,v.id);fail("damaged accepted")}catch(_:IllegalArgumentException){} }finally{root.deleteRecursively()}
    }
    @Test fun preservesLargeUnicodeMarkdownAndChecksExpectedContent() {
        val root=Files.createTempDirectory("cn-history").toFile()
        try {val s=store(root);val content="# 内容\n"+"中文记录".repeat(20000);val v=save(s,content=content,format=".md",expectedContent="# 原始笔记");assertEquals(content,s.read("note.md",v.id).content);try{save(s,v.id,expectedContent="过时文本");fail("stale text accepted")}catch(_:IllegalArgumentException){}}finally{root.deleteRecursively()}
    }
    @Test fun failedContentWriteDoesNotAdvanceCurrent() {
        val root=Files.createTempDirectory("cn-history").toFile()
        try {val v=save(store(root));val s=NoteHistory(root,{file,bytes->if(file.extension=="html")throw java.io.IOException("disk full") else writer(file,bytes)});try{save(s,v.id,content="<p>失败</p>");fail("disk error ignored")}catch(_:java.io.IOException){};assertEquals(v.id,store(root).list("note.md").currentId);assertEquals(2,store(root).list("note.md").versions.size)}finally{root.deleteRecursively()}
    }
    @Test fun uncertainCommitDoesNotDeletePotentiallyCommittedSnapshots() {
        val root=Files.createTempDirectory("cn-history").toFile()
        try {val v=save(store(root));val s=NoteHistory(root,{file,bytes->writer(file,bytes);if(file.name=="ledger.bin")throw java.io.IOException("commit acknowledgement lost")});val id=request();try{save(s,v.id,request=id,content="<p>已写入</p>");fail("unknown result ignored")}catch(_:java.io.IOException){};val reopened=store(root);val head=reopened.list("note.md").currentId!!;assertEquals("<p>已写入</p>",reopened.read("note.md",head).content);assertEquals(head,save(reopened,v.id,request=id,content="<p>已写入</p>").id)}finally{root.deleteRecursively()}
    }
    @Test fun revisionArchivesActualFileAndAnnotationsBeforeReplacingSource() {
        val root=Files.createTempDirectory("cn-revision").toFile()
        try {
            val original=File(root,"note.md").apply{writeText("# 旧标题\n保留正文")};val history=store(File(root,"history"))
            val annotations="{\"kind\":\"source-snapshot\",\"annotationSession\":\"包含圈选坐标和批注\"}"
            val id=request();val before=original.readText()
            val saved=history.save("note.md",id,null,null,"# 新标题\n保留正文",".md","AI 修订","{}",before,".md",before,{value ->
                assertTrue(root.walkTopDown().any{it.extension=="md"&&it!=original&&it.readText()==before});original.writeText(value)
            },annotations)
            assertEquals("# 新标题\n保留正文",original.readText());val old=history.read("note.md",saved.parentId!!)
            assertEquals(before,old.content);assertEquals(annotations,old.version.provenance)
            assertEquals(saved.id,history.save("note.md",id,null,null,"# 新标题\n保留正文",".md","AI 修订","{}",original.readText(),".md",before,{original.writeText(it)},annotations).id)
        } finally {root.deleteRecursively()}
    }
    @Test fun failedSourceWriteOrIndexCommitNeverReportsSuccessfulRevision() {
        for(failCommit in listOf(false,true)) {
            val root=Files.createTempDirectory("cn-revision-failure").toFile()
            try {
                var source="# 旧内容"
                val history=NoteHistory(root,{file,bytes -> if(failCommit&&file.name=="ledger.bin")throw java.io.IOException("index full");writer(file,bytes)})
                try{history.save("note.md",request(),null,null,"# 新内容",".md","AI","{}",source,".md",source,{value -> if(!failCommit)throw java.io.IOException("write failed");source=value});fail("failed save accepted")}catch(_:java.io.IOException){}
                assertEquals("# 旧内容",source);assertNull(store(root).list("note.md").currentId)
            }finally{root.deleteRecursively()}
        }
    }

}
