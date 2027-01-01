// The interface is written in Chinese; this table holds the same words in English.
// A key with `名称/` in front is for a word that needs two different translations.
export const EN = {
  // top bar
  文件: 'File', 新建: 'New', 打开: 'Open', 保存: 'Save', 导出: 'Export', 视图: 'View', 源码: 'Source', 设置: 'Settings',
  'Markdown 源码': 'Markdown source', 正文: 'Text', 未命名: 'Untitled', 未保存: 'Unsaved', '{n} 字': '{n} words',
  // writing
  折叠标题: 'Toggle title', '写点什么，或输入 / 插入内容': 'Write something, or type / to insert',
  一级标题: 'Heading 1', 二级标题: 'Heading 2', 三级标题: 'Heading 3', 四级标题: 'Heading 4', 五级标题: 'Heading 5', 六级标题: 'Heading 6',
  折叠块: 'Toggle', 待办: 'To-do', 无序列表: 'Bulleted list', 有序列表: 'Numbered list', 引用: 'Quote', 代码块: 'Code block', 表格: 'Table', 图片: 'Picture', 分割线: 'Divider', 跳到: 'Go to',
  下面加行: 'Add row below', 上面加行: 'Add row above', 右边加列: 'Add column right', 左边加列: 'Add column left', 左对齐: 'Align left', 居中: 'Align center', 右对齐: 'Align right',
  插入: 'Insert', 收起: 'Collapse', 展开: 'Expand', '待办：{text}': 'To-do: {text}', 空: 'empty', '按原样保留，可在源码里修改': 'Kept as written. Edit it in Source.',
  // toolbars
  文字样式: 'Text style', 加粗: 'Bold', '加粗 Ctrl+B': 'Bold Ctrl+B', 粗: 'B', 斜体: 'Italic', '斜体 Ctrl+I': 'Italic Ctrl+I', 斜: 'I',
  删除线: 'Strikethrough', '删除线 Ctrl+Shift+S': 'Strikethrough Ctrl+Shift+S', 删: 'S', 行内代码: 'Inline code', '行内代码 Ctrl+E': 'Inline code Ctrl+E', 码: 'Code',
  链接: 'Link', '链接 Ctrl+K': 'Link Ctrl+K', 链: 'Link', 链接地址: 'Link address', '粘贴链接，留空则取消链接': 'Paste a link, or clear to remove it', 确定: 'Apply',
  加行: 'Add row', 加列: 'Add column', 删行: 'Delete row', 删列: 'Delete column', 左: 'Left', 中: 'Center', 右: 'Right', 删表: 'Delete table',
  小: 'Small', '图片/中': 'Medium', 原大: 'Full size', 删图: 'Delete',
  // settings
  颜色: 'Colours', 字体: 'Fonts', 字号: 'Text size', '字号 {n}': 'Text size {n}', 缩小: 'Smaller', 放大: 'Larger', 恢复默认字号: 'Back to the default size', 语言: 'Language',
  跟随系统: 'System', 纸本: 'Paper', 冷白: 'Cool white', 宣纸: 'Rice paper', 护眼棕: 'Sepia', 石墨: 'Graphite', 苔原: 'Moss', 午夜蓝: 'Midnight',
  字体随主题: 'Match theme', 书斋: 'Study', 长读: 'Long read', 笺纸: 'Letter', 铜版: 'Etching', 今日: 'Today',
  显示编辑按钮: 'Show editing buttons', 使用说明: 'How to use', 编辑按钮: 'Editing buttons', 代码: 'Code block', 列表: 'Bullets', 编号: 'Numbers',
  '先选中文字，再加链接。': 'Select some text first, then add a link.',
  // export
  关闭: 'Close', 格式: 'Format', '打印、归档、发给别人': 'To print, file or send', '单个网页，浏览器直接打开，折叠块还能点开': 'One web page. Toggles still open and close.',
  '原稿的副本，任何编辑器都能改': 'A copy of the source, for any editor', '导出/折叠块': 'Toggles', 全部展开: 'Expand all', 和现在一样: 'As they are', 全部收起: 'Collapse all',
  标准: 'Standard', 大: 'Large', 主题: 'Theme', 纸张: 'Paper size', 'A4 横向': 'A4 landscape', 页码: 'Page numbers', 页眉写文件名: 'File name at the top',
  '内嵌字体，在哪里打开都一样（文件会大几 MB）': 'Include the fonts, so it looks the same anywhere (adds a few MB)',
  '把图片嵌进文件，单独发给别人也能看到': 'Put the pictures inside the file, so it can be sent on its own',
  '下一步会打开打印窗口，在“目标打印机”里选“另存为 PDF”。': 'The print window opens next. Choose “Save as PDF” as the destination.',
  文件名: 'File name', 取消: 'Cancel', '导出 {format}': 'Export {format}', '还没有内容可以导出。': 'There is nothing to export yet.',
  // find and replace
  查找: 'Find', 查找和替换: 'Find and replace', 替换: 'Replace', '替换 Ctrl+H': 'Replace Ctrl+H', 替换为: 'Replace with', 全部替换: 'Replace all', 没有找到: 'Not found', '已替换 {n} 处': 'Replaced {n}',
  上一个: 'Previous', '上一个 Shift+Enter': 'Previous Shift+Enter', 下一个: 'Next', '下一个 Enter': 'Next Enter', '关闭 Esc': 'Close Esc',
  // earlier versions, and saving by itself
  历史版本: 'History', 范围: 'Scope', 这篇: 'This document', 所有文稿: 'All documents', 预览: 'Preview', 清空: 'Clear', 恢复这一份: 'Restore this one', 今天: 'Today', 昨天: 'Yesterday',
  '还没有历史版本。写作时每隔几分钟会留一份。': 'No versions yet. One is kept every few minutes as you write.', '这篇还没有历史版本。': 'No versions of this document yet.',
  就是现在的内容: 'The same as now', '比现在多 {n} 字': '{n} more words than now', '比现在少 {n} 字': '{n} fewer words than now', 字数和现在一样: 'The same number of words as now',
  '已恢复。恢复前的内容也留在历史版本里。': 'Restored. What you had before is in the history too.',
  '清空所有文稿的历史版本？清空后找不回来。正在写的内容和存好的文件不受影响。': 'Clear the history of every document? It cannot be brought back. What you are writing and your saved files stay as they are.', 全部清空: 'Clear all',
  自动保存到文件: 'Save to the file automatically', '未保存，请按一次 Ctrl+S': 'Unsaved. Press Ctrl+S once',
  '按 Ctrl+S 存过一次后，停笔几秒就会自动写进文件。': 'Save once with Ctrl+S. From then on the file is written whenever you pause for a few seconds.',
  '“{name}”在别处被改过，自动保存先停下。按 Ctrl+S 再决定。': '“{name}” was changed somewhere else, so automatic saving has stopped. Press Ctrl+S to decide.',
  // questions and messages
  '没能生成 PDF。': 'The PDF could not be made.',
  '打不开“{name}”。': 'Could not open “{name}”.',
  不保存: 'Don’t save', 覆盖: 'Overwrite', 重新选: 'Choose again', 嵌进文稿: 'Put in the document', 存到文件夹: 'Save to folder',
  '“{name}”还没保存。': '“{name}” has unsaved changes.',
  '“{name}”在别处被改过。继续保存会覆盖那边的修改。': '“{name}” was changed somewhere else. Saving now overwrites those changes.',
  已保存: 'Saved', '已下载“{name}”': 'Downloaded “{name}”', '已导出“{name}”': 'Exported “{name}”',
  '没有写入权限，文件未保存。': 'No permission to write, so the file was not saved.',
  '没能写入“{name}”，内容还在这里。请检查文件是否还在、是否只读。': 'Could not write to “{name}”. Your text is still here. Check that the file still exists and is not read-only.',
  '这个文件是 GBK 编码，保存时会转成 UTF-8。': 'This file uses GBK encoding. Saving converts it to UTF-8.',
  '只能放图片，或 .md、.txt 文件。': 'Only pictures, .md and .txt files can be dropped here.',
  '这个浏览器不能自动暂存，关闭前请先保存。': 'This browser cannot keep a draft. Save before you close the window.',
  '{{zh}}已在另一个窗口打开。这个窗口不会自动暂存，关闭前请先保存。': '{{en}} is open in another window. This one keeps no draft, so save before you close it.',
  // pictures
  '新图片没能暂存，关闭前请先保存。': 'The new picture is not in the draft. Save before you close the window.',
  '“{folder}”里没有“{name}”。请选文稿所在的文件夹。': '“{name}” is not in “{folder}”. Choose the folder that holds the document.',
  '文稿里有 {n} 张新图片。存到文稿旁边的 assets 文件夹，还是嵌进文稿里？嵌入后只有一个文件，但会大很多。': 'New pictures: {n}. Save them to an “assets” folder beside the document, or put them in the document? That keeps everything in one file, but makes it much larger.',
  '没有文件夹的写入权限，图片和文稿都没有保存。': 'No permission to write to the folder. Neither the pictures nor the document were saved.',
  '没能打开这个文件夹。': 'Could not open this folder.',
  '图片打不开 {label}': 'Could not open picture {label}', '找不到图片 {label}': 'Picture not found: {label}',
  '图片 {label}，点这里允许读取文稿所在的文件夹': 'Picture {label}. Click to allow reading the document’s folder.',
  '图片 {label}，点这里选文稿所在的文件夹': 'Picture {label}. Click to choose the document’s folder.',
}

// The page's own `lang` says which language is showing; a script at the top of the page sets it first.
export const english = () => globalThis.document?.documentElement.lang === 'en'
export const tr = (text, values = {}) =>
  ((english() && EN[text]) || text).replace(/\{(\w+)\}/g, (all, k) => values[k] ?? all)

const CHINESE = /\p{Script=Han}/u
const fixed = [] // [write, key]
/** Remembers the Chinese words in the page itself, so they can be put in either language. */
export function collect(root) {
  const add = (el, text, write) => {
    const key = text.trim()
    const own = `${el.closest('[data-word]')?.dataset.word}/${key}`
    if (CHINESE.test(key)) fixed.push([write, own in EN ? own : key, key])
  }
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n; (n = walk.nextNode()); ) {
    const node = n
    if (!node.parentElement.closest('script, [data-as-is]')) add(node.parentElement, node.data, (t) => (node.data = t))
  }
  for (const name of ['aria-label', 'title', 'placeholder'])
    for (const el of root.querySelectorAll(`[${name}]`)) add(el, el.getAttribute(name), (t) => el.setAttribute(name, t))
}
export const paintWords = () => fixed.forEach(([write, key, zh]) => write(english() ? EN[key] ?? zh : zh))
