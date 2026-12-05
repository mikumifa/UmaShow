export async function copyText(value: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return;
    }
  } catch {
    // Android WebView versions without clipboard permission use the fallback.
  }

  const input = document.createElement('textarea');
  input.value = value;
  input.setAttribute('readonly', '');
  input.style.position = 'fixed';
  input.style.top = '0';
  input.style.left = '0';
  input.style.fontSize = '16px';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.focus({ preventScroll: true });
  input.select();
  input.setSelectionRange(0, value.length);
  const copied = document.execCommand('copy');
  input.remove();
  if (!copied) throw new Error('当前系统拒绝了剪贴板访问');
}
