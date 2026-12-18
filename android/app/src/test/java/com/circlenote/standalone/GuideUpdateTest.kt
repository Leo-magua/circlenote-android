package com.circlenote.standalone
import java.io.File
import java.security.MessageDigest
import java.nio.file.Files
import org.junit.Assert.*
import org.junit.Test
class GuideUpdateTest {
 @Test fun keepsEditedOriginalAndAddsGuideOnlyOnce(){
  val root=Files.createTempDirectory("guide-upgrade").toFile()
  try{val original=File(root,"00-开始使用.html").apply{writeText("user edited")}
   guides.ensure(root,"new illustrated guide"){f,s->f.writeText(s)}
   val guide=File(root,"00-开始使用（图解）.html");assertEquals("user edited",original.readText());assertEquals("new illustrated guide",guide.readText())
   guide.writeText("user edited guide");guides.ensure(root,"new illustrated guide"){f,s->f.writeText(s)};assertEquals("user edited guide",guide.readText())
  }finally{root.deleteRecursively()}
 }
 @Test fun noDuplicateForFreshInstallAndNameCollisionsKeepUserFiles(){
  val root=Files.createTempDirectory("guide-collision").toFile()
  try{File(root,"00-开始使用.html").writeText("new");guides.ensure(root,"new"){f,s->f.writeText(s)};assertEquals(2,root.listFiles()!!.size)
   File(root,".guide-015").delete();File(root,"00-开始使用.html").writeText("old");File(root,"00-开始使用（图解）.html").writeText("user document")
   guides.ensure(root,"new"){f,s->f.writeText(s)};assertEquals("user document",File(root,"00-开始使用（图解）.html").readText());assertEquals("new",File(root,"00-开始使用（图解0.1.5）.html").readText())
  }finally{root.deleteRecursively()}
 }
 private fun legacy() = "<p>Example original guide</p>"
 private val illustrated = "<p>Example illustrated guide</p>"
 private fun digest(s: String) = MessageDigest.getInstance("SHA-256")
     .digest(s.toByteArray()).joinToString("") { "%02x".format(it.toInt() and 255) }
 private val guides = GuideUpdate(setOf(digest(legacy())), digest(illustrated))
 @Test fun retiresUnmodifiedTextAfterIllustratedCopyAndKeepsBackup(){
  val root=Files.createTempDirectory("guide-retire").toFile()
  try{val old=File(root,"00-开始使用.html").apply{writeText(legacy())}
   guides.retireLegacy(root,"illustrated"){f,s->f.parentFile.mkdirs();f.writeText(s)}
   assertFalse(old.exists());assertEquals("illustrated",File(root,"00-开始使用（图解）.html").readText())
   assertEquals(legacy(),File(root,".guide-archive").listFiles()!!.single().readText())
   guides.retireLegacy(root,"illustrated"){f,s->f.writeText(s)};assertEquals(1,File(root,".guide-archive").listFiles()!!.size)
  }finally{root.deleteRecursively()}
 }
 @Test fun editedTextAndNotesWithHistoryArePreserved(){
  for(hasHistory in listOf(false,true)){
   val root=Files.createTempDirectory("guide-keep").toFile()
   try{val text=if(hasHistory)legacy() else legacy()+"user edit";val old=File(root,"00-开始使用.html").apply{writeText(text)}
    if(hasHistory){val digest=java.security.MessageDigest.getInstance("SHA-256").digest(old.name.toByteArray()).joinToString(""){"%02x".format(it.toInt() and 255)};File(root,".circlenote-history/$digest/ledger.bin").apply{parentFile.mkdirs();writeText("history")}}
    guides.retireLegacy(root,"illustrated"){f,s->f.writeText(s)};assertEquals(text,old.readText());assertFalse(File(root,".guide-archive").exists())
   }finally{root.deleteRecursively()}
  }
 }
 @Test fun illustratedNameCollisionAndBackupFailureKeepUserData(){
  val root=Files.createTempDirectory("guide-failure").toFile()
  try{val old=File(root,"00-开始使用.html").apply{writeText(legacy())};File(root,"00-开始使用（图解）.html").writeText("edited guide")
   try{guides.retireLegacy(root,"illustrated"){f,s->if(f.parentFile.name==".guide-archive")throw java.io.IOException("fixture failure") else f.writeText(s)};fail("backup must fail")}catch(_:java.io.IOException){}
   assertTrue(old.exists());assertFalse(File(root,".guide-017").exists());assertEquals("edited guide",File(root,"00-开始使用（图解）.html").readText())
   guides.retireLegacy(root,"illustrated"){f,s->f.parentFile.mkdirs();f.writeText(s)};assertFalse(old.exists());assertEquals("edited guide",File(root,"00-开始使用（图解）.html").readText())
  }finally{root.deleteRecursively()}
 }

 @Test fun currentGuideArchivesOnlyUneditedGuideAndRunsOnce(){
  val root=Files.createTempDirectory("guide-current").toFile()
  try{
   val old=illustrated
   File(root,"00-开始使用（图解）.html").writeText(old)
   File(root,"00-开始使用.html").writeText(old+"user edited")
   val write={f:File,s:String->f.parentFile.mkdirs();f.writeText(s);Unit}
   guides.current(root,"current",write)
   assertEquals("current",File(root,"00-当前使用指南.html").readText())
   assertEquals(old,File(root,"历史资料/使用指南/00-开始使用（图解）.html").readText())
   assertFalse(File(root,"00-开始使用（图解）.html").exists())
   assertEquals(old+"user edited",File(root,"00-开始使用.html").readText())
   File(root,"00-当前使用指南.html").writeText("edited current")
   guides.current(root,"current",write)
   assertEquals("edited current",File(root,"00-当前使用指南.html").readText())
  }finally{root.deleteRecursively()}
 }
 @Test fun currentGuideKeepsHistoryAndUserNameCollisions(){
  val root=Files.createTempDirectory("guide-current-history").toFile()
  try{
   val shipped=illustrated
   val old=File(root,"00-开始使用.html").apply{writeText(shipped)}
   val digest=java.security.MessageDigest.getInstance("SHA-256").digest(old.name.toByteArray()).joinToString(""){"%02x".format(it.toInt() and 255)}
   File(root,".circlenote-history/$digest/ledger.bin").apply{parentFile.mkdirs();writeText("history")}
   File(root,"00-当前使用指南.html").writeText("user document")
   guides.current(root,"current"){f,s->f.parentFile.mkdirs();f.writeText(s)}
   assertTrue(old.exists());assertEquals("user document",File(root,"00-当前使用指南.html").readText())
   assertEquals("current",File(root,"00-当前使用指南（0.1.15-1）.html").readText())
  }finally{root.deleteRecursively()}
 }

}
