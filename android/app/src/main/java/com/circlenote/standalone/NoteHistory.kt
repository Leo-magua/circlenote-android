package com.circlenote.standalone

import java.io.*
import java.security.MessageDigest
import java.util.UUID

/** Immutable snapshots plus one atomically replaced local index. No network or model dependency. */
class NoteHistory(private val root: File, private val atomicWrite: (File, ByteArray) -> Unit, private val atomicRead:(File)->ByteArray={it.readBytes()}) {
    data class Version(val id:String,val number:Int,val parentId:String?,val created:Long,val title:String,val format:String,val sha256:String,val provenance:String,val sourceHash:String,val sourceFormat:String,val requestId:String,val fingerprint:String)
    data class Ledger(val path:String,var currentId:String?,val versions:MutableList<Version>,val activations:MutableMap<String,Pair<String,String>>)
    data class Detail(val version:Version,val content:String,val sourceContent:String,val sourceFormat:String)
    private val formats=setOf(".html",".md",".markdown",".txt")
    private fun hash(bytes:ByteArray)=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it.toInt() and 255) }
    private fun hash(text:String)=hash(text.toByteArray(Charsets.UTF_8))
    private fun id(value:String?)=value!=null&&value.matches(Regex("[a-f0-9]{32}"))
    private fun validPath(path:String) {
        require(path.isNotBlank()&&path.length<=1024&&!path.contains('\\')&&path.none { it.code<32 }&&path.split('/').none { it.isBlank()||it.startsWith('.') }) { "无效的历史笔记路径" }
        require("."+path.substringAfterLast('.').lowercase() in formats) { "不支持的笔记格式" }
    }
    private fun book(path:String):File { validPath(path);return File(root,hash(path)).also { it.mkdirs() } }
    private fun DataOutputStream.text(value:String) { val bytes=value.toByteArray(Charsets.UTF_8);writeInt(bytes.size);write(bytes) }
    private fun DataInputStream.text(max:Int=256*1024):String { val size=readInt();require(size in 0..max) { "历史索引损坏" };val bytes=ByteArray(size);readFully(bytes);return bytes.toString(Charsets.UTF_8) }
    private fun load(path:String):Ledger {
        val file=File(book(path),"ledger.bin")
        if(!file.exists()&&!File(file.path+".bak").exists())return Ledger(path,null,mutableListOf(),mutableMapOf())
        val raw=atomicRead(file);require(raw.size<=64*1024*1024) { "历史索引过大" }
        DataInputStream(raw.inputStream()).use { input ->
            require(input.readInt()==0x434E4831) { "历史索引格式无效" }
            require(input.text()==path) { "历史来源不匹配" }
            val current=input.text().ifEmpty { null };val count=input.readInt();require(count in 0..10000) { "历史索引损坏" }
            val versions=MutableList(count) { Version(input.text(),input.readInt(),input.text().ifEmpty { null },input.readLong(),input.text(),input.text(),input.text(),input.text(),input.text(),input.text(),input.text(),input.text()) }
            val operations=input.readInt();require(operations in 0..100000) { "历史索引损坏" }
            val activations=mutableMapOf<String,Pair<String,String>>()
            repeat(operations) { activations[input.text()]=Pair(input.text(),input.text()) }
            require(input.read()==-1&&versions.all { id(it.id)&&it.format in formats&&it.number>0 }&&(current==null||versions.any { it.id==current })) { "历史索引损坏" }
            return Ledger(path,current,versions,activations)
        }
    }
    private fun commit(ledger:Ledger) {
        val buffer=ByteArrayOutputStream()
        DataOutputStream(buffer).use { output ->
            output.writeInt(0x434E4831);output.text(ledger.path);output.text(ledger.currentId?:"");output.writeInt(ledger.versions.size)
            ledger.versions.forEach { v -> output.text(v.id);output.writeInt(v.number);output.text(v.parentId?:"");output.writeLong(v.created);output.text(v.title);output.text(v.format);output.text(v.sha256);output.text(v.provenance);output.text(v.sourceHash);output.text(v.sourceFormat);output.text(v.requestId);output.text(v.fingerprint) }
            output.writeInt(ledger.activations.size);ledger.activations.forEach { (request,data) -> output.text(request);output.text(data.first);output.text(data.second) }
        }
        require(buffer.size()<=64*1024*1024&&ledger.versions.size<=10000&&ledger.activations.size<=100000) { "历史索引容量已满，请先备份笔记" }
        atomicWrite(File(book(ledger.path),"ledger.bin"),buffer.toByteArray())
    }
    @Synchronized fun list(path:String):Ledger=load(path)
    @Synchronized fun listAll():Map<String,Ledger> {
        if(!root.exists())return emptyMap()
        return root.listFiles().orEmpty().filter { it.isDirectory&&it.name.matches(Regex("[a-f0-9]{64}"))&&(File(it,"ledger.bin").isFile||File(it,"ledger.bin.bak").isFile) }.associate { dir ->
            val path=DataInputStream(atomicRead(File(dir,"ledger.bin")).inputStream()).use { input ->require(input.readInt()==0x434E4831);input.text() }
            require(hash(path)==dir.name) { "历史来源不匹配" };path to load(path)
        }
    }
    @Synchronized fun read(path:String,versionId:String):Detail {
        require(id(versionId)) { "版本编号无效" }
        val v=load(path).versions.find { it.id==versionId }?:throw IllegalArgumentException("版本不存在")
        val file=File(book(path),"${v.id}${v.format}");require(file.isFile&&file.length()<=8L*1024*1024) { "版本文件缺失或过大" }
        val bytes=file.readBytes();require(hash(bytes)==v.sha256) { "版本文件校验失败" }
        require(v.sourceHash.matches(Regex("[a-f0-9]{64}"))) { "原文快照无效" }
        val source=File(book(path),"source-${v.sourceHash}.note");require(source.isFile&&source.length()<=8L*1024*1024) { "原文快照缺失" }
        val original=source.readBytes();require(hash(original)==v.sourceHash) { "原文快照校验失败" }
        return Detail(v,bytes.toString(Charsets.UTF_8),original.toString(Charsets.UTF_8),v.sourceFormat)
    }
    @Synchronized fun save(path:String,requestId:String,expectedCurrent:String?,parentId:String?,content:String,format:String,title:String,provenance:String,sourceContent:String,sourceFormat:String,expectedContent:String?=null,replaceSource:((String)->Unit)?=null,backupProvenance:String="{\"kind\":\"source-snapshot\"}"):Version {
        require(id(requestId)&&(expectedCurrent==null||id(expectedCurrent))&&(parentId==null||id(parentId))) { "保存编号无效" }
        require(format in formats&&sourceFormat in formats&&title.length<=120&&provenance.toByteArray().size<=128*1024) { "版本信息无效或过大" }
        require(content.toByteArray().size<=8*1024*1024&&sourceContent.toByteArray().size<=8*1024*1024) { "笔记超过 8 MB" }
        if(format==".html")require(Regex("<(html|body|article|main|section|h[1-6]|p|div|table|ul)(\\s|>)",RegexOption.IGNORE_CASE).containsMatchIn(content)) { "请提供可呈现的 HTML" }
        val fingerprintBuffer=ByteArrayOutputStream()
        DataOutputStream(fingerprintBuffer).use { output -> listOf(expectedCurrent?:"",parentId?:"",format,title,provenance,content,expectedContent?:"").forEach { output.text(it) } }
        if(replaceSource!=null)DataOutputStream(fingerprintBuffer).use { it.text(backupProvenance) }
        val fingerprint=hash(fingerprintBuffer.toByteArray())
        val ledger=load(path)
        ledger.versions.find { it.requestId==requestId }?.let { require(it.fingerprint==fingerprint) { "请求编号已用于不同内容" };return it }
        require(ledger.currentId==expectedCurrent) { "当前内容已变化，草稿已保留，请刷新历史" }
        require(parentId==null||ledger.versions.any { it.id==parentId }) { "父版本不存在" }
        if(ledger.currentId!=null)read(path,ledger.currentId!!)
        if(expectedContent!=null)require((if(parentId!=null)read(path,parentId).content else sourceContent)==expectedContent) { "原文已变化，草稿已保留" }
        val created=mutableListOf<File>()
        fun immutable(file:File,bytes:ByteArray) { if(!file.exists()){atomicWrite(file,bytes);created.add(file)} }
        fun append(value:String,kind:String,label:String,parent:String?,info:String):Version {
            val sourceHash=hash(sourceContent);immutable(File(book(path),"source-$sourceHash.note"),sourceContent.toByteArray(Charsets.UTF_8))
            val version=Version(UUID.randomUUID().toString().replace("-",""),(ledger.versions.maxOfOrNull { it.number }?:0)+1,parent,System.currentTimeMillis(),label,kind,hash(value),info,sourceHash,sourceFormat,requestId,fingerprint)
            immutable(File(book(path),"${version.id}${version.format}"),value.toByteArray(Charsets.UTF_8));ledger.versions.add(version);return version
        }
        var committing=false;var replaced=false
        try {
            var parent=parentId
            if(ledger.versions.isEmpty()||replaceSource!=null)parent=append(sourceContent,sourceFormat,"修改前备份",parent,backupProvenance).id
            // The source snapshot has its own request marker; idempotency belongs to the actual edit.
            if(parent!=parentId&&parent!=null){
                if(replaceSource!=null)immutable(File(book(path),"$parent.annotations.json"),backupProvenance.toByteArray(Charsets.UTF_8))
                val index=ledger.versions.indexOfFirst { it.id==parent };ledger.versions[index]=ledger.versions[index].copy(requestId="source-$parent",fingerprint="source-snapshot")}
            val result=append(content,format,title.ifBlank { "内容修改" },parent,provenance);ledger.currentId=result.id
            if(replaceSource!=null){replaceSource(content);replaced=true}
            committing=true;commit(ledger);return result
        }catch(e:Exception){
            // A failed acknowledgement can follow a committed ledger. Never undo a committed edit.
            val committed=committing&&runCatching { load(path).versions.any { it.requestId==requestId } }.getOrDefault(true)
            if(replaced&&!committed)try{replaceSource?.invoke(sourceContent)}catch(restore:Exception){e.addSuppressed(restore)}
            if(!committing)created.forEach { it.delete() };throw e
        }
    }
    @Synchronized fun activate(path:String,requestId:String,expectedCurrent:String?,versionId:String):Version {
        require(id(requestId)&&id(versionId)&&(expectedCurrent==null||id(expectedCurrent))) { "回退编号无效" }
        val selected=read(path,versionId).version;val ledger=load(path);val fingerprint=hash("${expectedCurrent?:""}|$versionId")
        ledger.activations[requestId]?.let { require(it.first==fingerprint) { "回退请求已用于不同版本" };return selected }
        require(ledger.currentId==expectedCurrent) { "当前内容已变化，请刷新历史后回退" }
        ledger.currentId=versionId;ledger.activations[requestId]=Pair(fingerprint,versionId);commit(ledger);return selected
    }
}
