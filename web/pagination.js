(() => {
  "use strict";
  const integer = n => Number.isSafeInteger(Number(n)) ? Number(n) : 1;
  const clamp = (page, total) => Math.min(Math.max(1, integer(total)), Math.max(1, integer(page)));
  function numbers(total, page) {
    total = Math.max(0, integer(total));
    page = clamp(page, total);
    if (total <= 7) return Array.from({length: total}, (_, i) => i + 1);
    if (page <= 4) return [1, 2, 3, 4, 5, null, total];
    if (page >= total - 3) return [1, null, total-4, total-3, total-2, total-1, total];
    return [1, null, page-1, page, page+1, null, total];
  }
  function slice(items, page, size) {
    const total = Math.ceil(items.length / size);
    const current = clamp(page, total), offset = (current - 1) * size;
    return {total, current, start: items.length ? offset + 1 : 0, end: Math.min(offset + size, items.length),
      rows: items.slice(offset, offset + size)};
  }
  function mount(nav, total, page, {href, change, label, jump = false, description} = {}) {
    nav.replaceChildren();
    nav.classList.add("site-pager");
    nav.hidden = total <= 1;
    if (nav.hidden) return;
    const current = clamp(page, total);
    const group = document.createElement("div");
    group.className = "pager-steps";
    nav.append(group);
    const go = value => {
      const next = clamp(value, total);
      if (next === current) return;
      if (!change) return location.assign(href(next));
      change(next);
      nav.querySelector('[aria-current="page"]')?.focus({preventScroll: true});
    };
    function control(value, text, name, kind = "") {
      const disabled = value < 1 || value > total;
      const el = document.createElement(href && !disabled ? "a" : "button");
      if (el.tagName === "A") el.href = href(value);
      else { el.type = "button"; el.disabled = disabled; }
      if (kind && el.tagName === "A") el.rel = kind;
      el.className = "pager-key " + kind;
      el.textContent = text;
      el.setAttribute("aria-label", name);
      el.title = name;
      if (!kind && value === current) el.setAttribute("aria-current", "page");
      if (change && !disabled) el.onclick = event => {
        if (href && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
        event.preventDefault();
        go(value);
      };
      group.append(el);
    }
    control(current-1, "‹", "이전 페이지", "prev");
    for (const n of numbers(total, current)) {
      if (n === null) {
        const gap = document.createElement("span");
        gap.className = "pager-gap";
        gap.setAttribute("aria-hidden", "true");
        gap.textContent = "…";
        group.append(gap);
      } else {
        const edge = n === total ? "마지막 페이지 · " : n === 1 ? "첫 페이지 · " : "";
        control(n, String(n), edge + n + "페이지" + (description ? " · " + description(n) : ""));
      }
    }
    control(current+1, "›", "다음 페이지", "next");
    if (label) {
      const status = document.createElement("span");
      status.className = "pager-info";
      status.textContent = label;
      nav.prepend(status);
    }
    if (jump) {
      const form = document.createElement("form");
      form.className = "pager-jump";
      form.innerHTML = '<input type="number" inputmode="numeric" min="1" step="1" required aria-label="이동할 페이지 번호"><span></span><button type="submit">이동</button>';
      const input = form.querySelector("input");
      input.max = total;
      input.value = current;
      form.querySelector("span").textContent = "/ " + total;
      form.onsubmit = event => { event.preventDefault(); go(input.valueAsNumber); };
      nav.append(form);
    }
  }
  function reveal(node) {
    if (node.getBoundingClientRect().top < -8) node.scrollIntoView({block:"start"});
  }
  window.SitePager = {clamp, numbers, slice, mount, reveal};
})();
