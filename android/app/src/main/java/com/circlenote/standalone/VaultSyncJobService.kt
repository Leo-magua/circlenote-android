package com.circlenote.standalone

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import java.util.concurrent.Executors

/** Background offline-to-online draft flusher for auto-sync cloud sources (GitHub & Private Vault). */
class VaultSyncJobService : JobService() {
    companion object {
        private const val JOB_ID = 18290
        private val executor = Executors.newSingleThreadExecutor()

        fun schedule(ctx: Context, delayMs: Long = 0L) {
            val app = ctx.applicationContext
            val scheduler = app.getSystemService(JobScheduler::class.java) ?: return
            val builder = JobInfo.Builder(JOB_ID, ComponentName(app, VaultSyncJobService::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setBackoffCriteria(30_000L, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
            if (delayMs > 0L) builder.setMinimumLatency(delayMs)
            scheduler.schedule(builder.build())
        }

        internal fun flushAttachedSources(ctx: Context): FlushResult {
            var synced = 0
            var conflicts = 0
            var failed = 0
            val catalog = ProjectCatalog(ctx.applicationContext)
            for (source in catalog.sources()) {
                if (!source.autoSync) continue
                val store = ProjectStore(ctx.applicationContext, source)
                if (!store.connected) continue
                val res = store.flushPendingDrafts()
                synced += res.synced
                conflicts += res.conflicts
                failed += res.failed
            }
            return FlushResult(synced, conflicts, failed)
        }

        internal fun flushAll(ctx: Context): FlushResult {
            var synced = 0
            var conflicts = 0
            var failed = 0
            runCatching { NotebookSyncManager.syncIfConnected(ctx.applicationContext) }
                .onSuccess { report ->
                    if (report != null) {
                        synced += report.pushed + report.pulled + report.deletedLocal + report.deletedRemote
                        conflicts += report.conflicts.size
                        failed += report.errors.size
                    }
                }
                .onFailure { failed++ }
            val attached = flushAttachedSources(ctx)
            synced += attached.synced
            conflicts += attached.conflicts
            failed += attached.failed
            return FlushResult(synced, conflicts, failed)
        }
    }

    override fun onStartJob(params: JobParameters): Boolean {
        executor.execute {
            val result = runCatching { flushAll(applicationContext) }
                .getOrElse { FlushResult(0, 0, 1) }
            jobFinished(params, result.failed > 0)
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = true
}
