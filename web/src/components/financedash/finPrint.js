// PDF = the browser's print dialog on a copy of one table, A4 landscape.
export function printNode(node, title, subtitle = '') {
  if (!node) return;
  document.getElementById('fin-print-root')?.remove();
  const root = document.createElement('div');
  root.id = 'fin-print-root';
  root.className = 'fin-page';
  const head = document.createElement('h1');
  head.textContent = title;
  const sub = document.createElement('p');
  sub.textContent = subtitle;
  const copy = node.cloneNode(true);
  // A cloned input keeps the typed value only if it is written back as an attribute.
  const typed = node.querySelectorAll('input');
  copy.querySelectorAll('input').forEach((input, i) => input.setAttribute('value', typed[i]?.value ?? ''));
  root.append(head, sub, copy);

  const page = document.createElement('style');
  page.textContent = '@page { size: A4 landscape; margin: 10mm; }';
  document.head.append(page);
  document.body.append(root);
  document.body.classList.add('fin-printing');

  const done = () => {
    document.body.classList.remove('fin-printing');
    root.remove();
    page.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
