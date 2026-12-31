// A minimal chat box for each editor: window.state() reads the editor's own model, not the DOM.
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { schema } from 'prosemirror-schema-basic';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap } from 'prosemirror-commands';
import { createEditor, $getRoot, KEY_ENTER_COMMAND, COMMAND_PRIORITY_HIGH } from 'lexical';
import { registerPlainText } from '@lexical/plain-text';
import Quill from 'quill';

const box = document.getElementById('box');
const sent = [];
const editors = {
  prosemirror(send) {
    const fresh = () => EditorState.create({ schema, plugins: [keymap({
      Enter: () => { send(); return true; },
      'Shift-Enter': (st, dispatch) => { dispatch(st.tr.replaceSelectionWith(schema.nodes.hard_break.create())); return true; },
    }), keymap(baseKeymap)] });
    const view = new EditorView(box, { state: fresh() });
    return { read: () => view.state.doc.textBetween(0, view.state.doc.content.size, '\n', '\n'), wipe: () => view.updateState(fresh()) };
  },
  lexical(send) {
    const el = document.createElement('div');
    el.contentEditable = 'true';
    box.append(el);
    const editor = createEditor({ onError(e) { throw e; } });
    editor.setRootElement(el);
    registerPlainText(editor);
    editor.registerCommand(KEY_ENTER_COMMAND, (e) => { if (e?.shiftKey) return false; e?.preventDefault(); send(); return true; }, COMMAND_PRIORITY_HIGH);
    return {
      read: () => editor.getEditorState().read(() => $getRoot().getTextContent()),
      wipe: () => editor.update(() => { $getRoot().clear(); $getRoot().selectEnd(); }, { discrete: true }),
    };
  },
  quill(send) {
    const quill = new Quill(box, { modules: { toolbar: false, keyboard: { bindings: { enter: { key: 'Enter', handler: () => { send(); } } } } } });
    return { read: () => quill.getText(), wipe: () => quill.setText('') };
  },
};
const send = () => { sent.push(editor.read()); editor.wipe(); };
const editor = editors[document.body.dataset.editor](send);
document.getElementById('go').onclick = send;
Object.assign(window, { state: editor.read, sent, reset: () => { editor.wipe(); sent.length = 0; } });
