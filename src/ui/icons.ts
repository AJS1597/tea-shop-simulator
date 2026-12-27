// Taste icons. They appear only beside taste words in orders and blend previews.
const PATHS = [
  // Calming: moon
  '<path d="M15.5 14.5A6.5 6.5 0 0 1 9.5 5a6.5 6.5 0 1 0 6 9.5Z"/>',
  // Energizing: sun
  '<circle cx="12" cy="12" r="3.4"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M18.7 5.3 17 7M7 17l-1.7 1.7"/>',
  // Sweetness: honey drop
  '<path d="M12 3.2c3.2 4 5.4 6.7 5.4 9.5a5.4 5.4 0 0 1-10.8 0c0-2.8 2.2-5.5 5.4-9.5Z"/>',
  // Zing: spark
  '<path d="M12 2.8 14.3 9.7 21.2 12l-6.9 2.3L12 21.2l-2.3-6.9L2.8 12l6.9-2.3Z"/>',
];

export function tasteIconSvg(index: number): string {
  return `<svg class="taste-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PATHS[index] ?? ''}</svg>`;
}
