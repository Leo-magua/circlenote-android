package com.circlenote.standalone

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

internal val UI_REPO = BuildConfig.UI_REPO
internal const val UI_BRANCH = "ui-updates"

internal class GitHubUiError(val code: Int) : IOException("GitHub HTTP $code")

/** Only the fixed GitHub Contents endpoint can receive a credential. */
internal fun githubUi(
    shell: Int, name: String, token: String, repo: String = UI_REPO,
    open: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection }
): ByteArray {
    require(shell > 0 && (name == "latest.json" || name.matches(Regex("[a-f0-9]{64}[.]bin"))))
    require(repo.isNotBlank() && token.isNotBlank())
    val conn = open(URL("https://api.github.com/repos/$repo/contents/$shell/$name?ref=$UI_BRANCH"))
    try {
        conn.instanceFollowRedirects = false
        conn.useCaches = false
        conn.connectTimeout = 10000
        conn.readTimeout = 18000
        conn.setRequestProperty("User-Agent", "CircleNote-Android")
        conn.setRequestProperty("Accept", "application/vnd.github.raw+json")
        conn.setRequestProperty("Authorization", "Bearer $token")
        conn.setRequestProperty("Accept-Encoding", "identity")
        conn.setRequestProperty("Cache-Control", "no-cache")
        val code = conn.responseCode
        if (code != 200) throw GitHubUiError(code)
        return conn.inputStream.bounded(if (name == "latest.json") MAX_MANIFEST else MAX_UI_FILE + 65536)
    } finally {
        conn.disconnect()
    }
}

internal fun githubError(error: GitHubUiError) = when (error.code) {
    401, 403, 404 -> "请检查 $UI_REPO 的 Contents 读取权限、令牌有效期和更新分支。"
    429 -> "GitHub 请求频繁，请稍后重试。"
    else -> "GitHub 更新暂时不可用（HTTP ${error.code}）。"
}
