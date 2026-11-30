const icons = {
  user: '<circle cx="12" cy="7" r="4"/><path d="M3 21v-2a9 9 0 0 1 18 0v2Z"/>',
  bookmark: '<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1Z"/>',
  left: '<path d="m14 6-6 6 6 6M8 12h12"/>',
  right: '<path d="m10 6 6 6-6 6M4 12h12"/>',
};
export const icon = (n) =>
  `<span class="ico" aria-hidden="true"><svg viewBox="0 0 24 24">${icons[n]}</svg></span>`;
