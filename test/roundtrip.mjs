// Files that must come back byte for byte after a trip through the editor.
export const exact = {
  标题与段落: '# 一\n\n## 二\n\n###### 六\n\n正文 **粗** *斜* ~~删~~ `码` [链接](https://a.com/x_y)\n',
  单换行: '第一行\n第二行  \n第三行\n',
  中文标点加粗: '他说<strong>“你好。”</strong>然后走了，<strong>注意：</strong>这里没有空格，**重点**不变\n',
  列表: '- 一\n- 二\n  - 二之一\n    - 更深\n- 三\n\n3. 三\n4. 四\n',
  十个以上: Array.from({ length: 11 }, (_, i) => `${i + 1}. 项`).join('\n') + '\n',
  待办里的折叠: '- [x] 事\n\n  <details>\n  <summary>题</summary>\n\n  内\n\n  </details>\n',
  表格里的代码: '| 甲 |\n| --- |\n| `a\\|b` |\n',
  待办: '- [ ] 未做\n- [x] 做了\n  - [ ] 子项\n',
  引用嵌套: '> 引用\n>\n> - 列表\n> - 列表\n',
  代码块: '```js\nconst a = "<b>**x**";\n\n  // 缩进\n```\n',
  含围栏的代码块: '````md\n```js\n1\n```\n````\n',
  折叠块: '<details open>\n<summary>标题</summary>\n\n内容 **粗**\n\n- 列表\n\n</details>\n\n后文\n',
  折叠嵌套: '<details>\n<summary>外</summary>\n\n<details>\n<summary>内 &lt;b&gt; <strong>粗</strong></summary>\n\n里面\n\n</details>\n\n</details>\n',
  列表里的折叠: '- 一\n\n  <details>\n  <summary>题</summary>\n\n  内\n\n  </details>\n- 二\n',
  表格: '| 甲 | 乙 |\n| --- | :---: |\n| a\\|b | **粗** |\n| 一<br>二 |  |\n',
  公式脚注: '质能 $E_a=mc^2$ 与 $$\\alpha_1 * b$$ 见[^1]，[[双链]]\n\n[^1]: 注\n',
  提示块: '> [!NOTE]\n> 内容\n',
  原始HTML: '<div align="center">\n  <img src="a.png">\n</div>\n\n文 <kbd>Ctrl</kbd> 字\n\n<!-- 注释 -->\n',
  转义: '\\# 不是标题，a_b_c，2 \\* 3，\\<b>，\\&amp;，5\\$\n',
  图片大小: '<img src="assets/图 1.png" alt="说明" width="240">\n\n字 <img src="b.png" alt="" width="480"> 尾\n',
  井号结尾: '# C \\#\n',
  中文地址: '![](assets/图片.png) 与 [链](https://a.com/中文)\n',
  图片: '![图](a.png "题") 与 ![](data:image/png;base64,AAAA)\n',
  自动链接: '<https://a.com/x_y>\n',
  分割线: '上\n\n---\n\n下\n',
}

// Different spelling, same meaning: the second trip must change nothing.
export const stable = {
  紧凑折叠: '<details><summary>题</summary>直接跟内容</details>\n',
  无标题折叠: '<details>\n\n只有内容\n\n</details>\n',
  混合列表: '- 普通\n- [ ] 待办\n- 普通\n',
  Setext: '标题\n===\n\n* 星号\n* 列表\n\n    缩进代码\n',
  松散列表: '- 一\n\n- 二\n\n  第二段\n',
  反斜杠换行: '甲\\\n乙\n',
  星号贴着标点: '他说**“你好。”**然后\n',
  引用链接: '[甲][a]\n\n[a]: https://a.com\n',
}

// Text typed into a paragraph must still be the same plain text after saving.
export const typed = [
  '# 井号', '- 横线', '1. 数字', '2024.', '+', '1) 数字', '> 大于', '<b>标签</b>', '&amp; 实体', '**星**', '`码`', '[x](y)', '![x](y)',
  '$a$', '[[x]]', '[^1]', '[^1]: 注', '| a | b |', '~~~', '```', '---', '===', '\\转义', 'a < b & c', '+ 加', '😀 _下划线_', '[a]: b',
  '<details>', 'https://a.com/x_y',
]
