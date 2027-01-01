import { Editor } from '@tiptap/core'
import { baseExtensions } from '../src/schema.js'
import { toHTML, toMarkdown } from '../src/markdown.js'

const editor = new Editor({ element: document.body.appendChild(document.createElement('div')), extensions: baseExtensions() })
window.load = (src) => {
  editor.commands.setContent(toHTML(src))
  return { md: toMarkdown(editor.state.doc), json: JSON.stringify(editor.getJSON()) }
}
window.fromJSON = (json) => {
  editor.commands.setContent(json)
  return toMarkdown(editor.state.doc)
}
