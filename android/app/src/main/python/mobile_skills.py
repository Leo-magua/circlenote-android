"""Built-in mobile skills; user edits are preserved on every initialization."""
SKILLS = {
    'note-writing': ('笔记写作：将用户材料整理为 Markdown、HTML 或 TXT 笔记并保存。', '''根据用户指定的主题、资料和结构整理笔记。需要读取时调用 circlenote_read_note，不能编造来源事实。
用户要求创建文件时，调用 circlenote_create_note(path, content) 保存到本地笔记，扩展名使用 .md、.html 或 .txt。只有工具返回 saved=true 才告知已保存；同名冲突时改名，不覆盖旧文件。
用户只要求建议或分析时直接回复，不擅自创建文件。'''),
    'annotation-revision': ('批注改稿：按引用原文和对应意见局部修改当前笔记。', '''如果提示中已给出原文源码或圈选位置对应的源码片段，直接对照修改，无需重复调用 circlenote_read_note；仅在缺少上下文时再读取或检索。
用户明确要求修改当前文件时调用 circlenote_apply_revision，每个 old_text 必须唯一匹配，保留无关内容和格式。
该工具只是暂存修订，必须等待应用保存确认，不能提前宣称已写入。'''),
    'text-to-diagram': ('长文转图解：将要点和关系整理为带连线的 HTML/SVG 图解笔记。', '''读取用户指定内容，提炼实体、步骤及关系，不添加原文没有的事实。
生成完整 HTML 文件，内嵌 SVG 图形、短标签、箭头或连线；设置中文字体、可读字号和适合手机的 viewBox，不使用外部脚本或远程资源。
用户要求新建图解时用 circlenote_create_note 保存 .html 文件；只分析原文时不保存。用户要求修改当前文件时用 circlenote_apply_revision。'''),
}

def seed_skills(root):
    for name, (description, instructions) in SKILLS.items():
        dest = root/'skills'/name/'SKILL.md'
        if not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(f'---\nname: {name}\ndescription: {description}\n---\n\n{instructions}\n', encoding='utf-8')
