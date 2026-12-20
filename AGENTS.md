# CircleNote Android 交付要求

**每次完成 Spatial 手机端功能、界面调整或修复，负责改代码的 Agent 都要主动完成发版。** 验证通过后自行提交、同步到 GitHub、打发布标签并核对结果。无需用户提醒或再次确认。用户当次明确要求只开 PR、只提交或暂不发版时，按当次要求执行。

## 工作分支与发布时机

- 本仓库为 `Leo-magua/circlenote-android`。Spatial 开发和发布使用 `design/spatial-glass`。即使从默认分支 `main` 进入，也先同步远端，在最新的 Spatial 分支基础上工作。保留已有本地改动。
- 每项任务只为最终验证通过的版本发一次。普通推送、未合并的 PR、中间提交、验证失败或仅涉及文档、工作约定、测试、CI 的改动均不打发布标签。
- 只有 GitHub 上的 `spatial-vX.Y.Z` 标签会触发手机更新。不要改成按普通提交或合并事件发布。

## 完成交付

1. 运行对应功能的回归检查。通过本地或 GitHub 的 `Android source checks` 验证源码、lint、前端及 Python 测试和 `npm run build:hermes`。涉及 Android 原生改动时，在具备 SDK 的环境运行相关测试。发布机会在推送前复验。
2. 将本次修改提交并推送到官方 Spatial 分支。走 PR 时，跟进到合并完成，核对最终合并提交及检查结果。确认待发布 SHA 与远端 `design/spatial-glass` 一致。如有并行改动，先核对内容并重新验证，禁止直接给未经验证的分支头打标签。
3. 查询 `git ls-remote --tags origin 'refs/tags/spatial-v*'`，核对标签实际指向的提交。同一提交已有发布标签时跟进现有发布，避免重复。以已发版本（初始基线 `0.1.31`）和远端有效标签中的最高版本为准，按三段数字比较，默认末位加一。用户指定更高版本时采用指定值。不要依赖源码内的旧版本号，发布机会自动设置版本名和递增的 versionCode。
4. 用上一步确定的版本组成 `tag`，用已验证的完整提交号设置 `sha`，只推送这一个标签。禁止批量推送、覆盖、移动或删除已有标签。若版本冲突，重新查询并核对。

   ```sh
   git tag -a "$tag" "$sha" -m "Spatial $tag"
   git push origin "refs/tags/$tag:refs/tags/$tag"
   git ls-remote origin "refs/tags/$tag" "refs/tags/$tag^{}"
   ```

5. 核对远端标签解引用后的 SHA。发布机每 5 分钟检查一次，自动构建、签名并通过私有更新通道推送。在发布机上跟进 `~/Library/Application Support/CircleNote/SpatialRelease/` 下的 `status.json` 和 `last.json`，核对标签、源码 SHA、版本及 APK 校验值。不得将 APK、私有下载地址、密钥或个人资料上传到公开仓库。
6. 交付时报告提交号、标签和实际进度。只有发布回执核验通过才能说“已推送更新”，手机安装仍需用户确认。无法读取回执时说明“标签已推送，发版结果待核实”。如权限不足、PR 未合并或构建失败，说明具体阻塞和已完成步骤。
