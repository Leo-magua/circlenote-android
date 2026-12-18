package com.circlenote.standalone
import java.io.File
import java.security.MessageDigest
/** Upgrade adds the illustrated guide once. User-edited notes are never replaced. */
internal class GuideUpdate(
    private val legacyHashes: Set<String> = setOf(
        "0bd742ae0509b7ff407d10e10fb5c16805d4b5d311df0bb3fc5805fecddf99f0",
        "86684650b0fe4b84391a88b1c5f9da88c4794fa0213126daab98b3766294f943",
        "396a129b78f0c84623b688d2fe66e404c3037e5067d5cb8a50824bc7c5a43029",
        "3e669bdc9bcd618f9d50120903c22f608c5d25043ea6ab850325e61a6ce02ebf"
    ),
    private val illustratedHash: String = "336bbbc749741f7c95486af5029811bda733e72fdce8ad6efff9773cbc8ba1a3"
) {
    fun ensure(root:File,guide:String,write:(File,String)->Unit){
        val marker=File(root,".guide-015")
        if(marker.exists())return
        val original=File(root,"00-开始使用.html")
        if(!original.isFile||original.readText()!=guide){
            var target=File(root,"00-开始使用（图解）.html")
            if(target.exists()&&target.readText()!=guide)target=File(root,"00-开始使用（图解0.1.5）.html")
            if(!target.exists())write(target,guide)
        }
        marker.writeText("0.1.5")
    }
    private fun hash(bytes:ByteArray)=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it.toInt() and 255)}
    /** Retire only exact old bundled text. Keep a hidden backup and any edited/history-bearing note. */
    fun retireLegacy(root:File,guide:String,write:(File,String)->Unit){
        val marker=File(root,".guide-017")
        if(marker.exists())return
        val original=File(root,"00-开始使用.html")
        if(original.isFile&&original.length()<=4096){
            val bytes=original.readBytes();val digest=hash(bytes)
            val history=File(root,".circlenote-history/"+hash(original.name.toByteArray(Charsets.UTF_8)))
            if(digest in legacyHashes&&history.listFiles().orEmpty().isEmpty()){
                if(root.listFiles().orEmpty().none{it.isFile&&it.name.startsWith("00-开始使用（图解")&&it.extension=="html"&&it.readText()==guide}){
                    var target=File(root,"00-开始使用（图解）.html");var n=1
                    while(target.exists()){target=File(root,"00-开始使用（图解0.1.7-${n++}）.html")}
                    write(target,guide)
                }
                val backup=File(root,".guide-archive/00-开始使用-${digest.take(12)}.html")
                if(!backup.exists())write(backup,bytes.toString(Charsets.UTF_8))
                check(backup.readBytes().contentEquals(bytes)){"旧说明备份校验失败"}
                check(original.readBytes().contentEquals(bytes)&&original.delete()){ "旧说明清理失败" }
            }
        }
        marker.writeText("0.1.7")
    }
    /** Install one current guide; archive only byte-identical shipped guides without history. */
    fun current(root:File,guide:String,write:(File,String)->Unit){
        val marker=File(root,".guide-0115")
        if(marker.exists())return
        var current=File(root,"00-当前使用指南.html")
        var n=1
        while(current.exists()&&current.readText()!=guide)current=File(root,"00-当前使用指南（0.1.15-${n++}）.html")
        if(!current.exists())write(current,guide)
        check(current.readText()==guide){"当前指南写入校验失败"}
        val receipt=File(root,".guide-0115-moves.json")
        val moves=if(receipt.isFile)org.json.JSONObject(receipt.readText()) else org.json.JSONObject()
        for(old in root.listFiles().orEmpty()){
            if(!old.isFile||!old.name.startsWith("00-开始使用")||old.extension!="html")continue
            val bytes=old.readBytes()
            if(hash(bytes)!=illustratedHash)continue
            val history=File(root,".circlenote-history/"+hash(old.name.toByteArray(Charsets.UTF_8)))
            if(history.listFiles().orEmpty().isNotEmpty())continue
            val archive=File(root,"历史资料/使用指南/"+old.name)
            if(archive.exists()&&!archive.readBytes().contentEquals(bytes))continue
            if(!archive.exists())write(archive,bytes.toString(Charsets.UTF_8))
            check(archive.readBytes().contentEquals(bytes)){"旧指南归档校验失败"}
            moves.put(old.name,archive.relativeTo(root).invariantSeparatorsPath)
            write(receipt,moves.toString())
            check(old.readBytes().contentEquals(bytes)&&old.delete()){"旧指南归档失败"}
        }
        marker.writeText("0.1.15")
    }

}
