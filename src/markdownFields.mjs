// markdownFields.mjs —— Markdown 字段的编辑/预览切换。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

const MD_DEPS = ['getD', 'document', 'renderMarkdown'];

export function createMarkdownFields(deps) {
  requireDeps(deps, MD_DEPS, 'markdownFields');
  const { getD, document, renderMarkdown } = deps;

  function setupMdField(textareaId) {
    var D = getD();
    var ta = D[textareaId];
    if (!ta) return;
    var preview = document.getElementById(textareaId + '-md');
    var btn = document.querySelector('.md-toggle[data-target="' + textareaId + '"]');
    if (!preview || !btn) return;

    function toEdit() {
      ta.hidden = false; preview.hidden = true; btn.textContent = '预览';
    }
    function toPreview() {
      var src = ta.value;
      if (!src.trim()) {
        preview.innerHTML = '<p class="md-empty">（空）</p>';
      } else {
        var html = renderMarkdown(src);
        preview.innerHTML = (html && html.trim()) ? html : '<p class="md-empty">（空）</p>';
      }
      ta.hidden = true; preview.hidden = false; btn.textContent = '编辑';
    }

    toEdit();                                 // 默认编辑态
    btn.addEventListener('click', function () {
      if (ta.hidden) toEdit(); else toPreview();
    });
    ta._resetMd = toEdit;                     // 打开任务详情时复位为编辑态
  }

  function setupMarkdownFields() {
    ['te-details', 'daily-progress', 'daily-issues', 'daily-plan', 'weekly-plan'].forEach(setupMdField);
  }

  return { setupMdField: setupMdField, setupMarkdownFields: setupMarkdownFields };
}
