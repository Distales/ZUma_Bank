const root = document.documentElement;
const motion = document.querySelector('#motion');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const trail = document.querySelector('#blood-trail');
let mousePosition;

function setPaused(paused) {
  root.classList.toggle('paused', paused);
  root.dataset.motion = paused ? 'paused' : 'active';
  motion.setAttribute('aria-pressed', String(paused));
  motion.textContent = paused ? 'Включить эффекты' : 'Пауза эффектов';
  if (paused) trail.replaceChildren();
}

setPaused(reduceMotion.matches);
reduceMotion.addEventListener('change', ({ matches }) => setPaused(matches));
motion.addEventListener('click', () => setPaused(!root.classList.contains('paused')));

window.addEventListener('pointermove', ({ pointerType, clientX, clientY }) => {
  if (pointerType === 'mouse') mousePosition = { x: clientX, y: clientY };
}, { passive: true });
document.documentElement.addEventListener('pointerleave', () => { mousePosition = undefined; });
window.addEventListener('blur', () => { mousePosition = undefined; });

window.setInterval(() => {
  if (!mousePosition || document.hidden || root.classList.contains('paused')) return;
  const droplet = document.createElement('i');
  const size = 3 + Math.random() * 5;
  const drift = (Math.random() - .5) * 40;
  const distance = 36 + Math.random() * 105;
  droplet.style.cssText = `left:${mousePosition.x + 3}px;top:${mousePosition.y + 9}px;width:${size}px;height:${size * 1.4}px`;
  trail.append(droplet);
  droplet.animate([
    { transform: 'translate(0, 0) scale(.55)', opacity: 1, offset: 0 },
    { transform: `translate(${drift * .36}px, ${distance * .27}px) scale(1.1)`, opacity: 1, offset: .58 },
    { transform: `translate(${drift}px, ${distance}px) scale(.75, 1.4)`, opacity: 0, offset: 1 },
  ], { duration: 650 + Math.random() * 500 }).onfinish = () => droplet.remove();
}, 95);

const presets = document.querySelectorAll('[data-preset]');
for (const preset of presets) {
  preset.addEventListener('click', () => {
    root.dataset.palette = preset.dataset.preset;
    for (const option of presets) option.setAttribute('aria-pressed', String(option === preset));
  });
}

const receive = document.querySelector('#receive');
const channel = document.querySelector('#channel');
const message = document.querySelector('#message');
receive.addEventListener('click', async () => {
  receive.disabled = true;
  channel.textContent = 'ОРАКУЛ / ПОИСК';
  message.textContent = 'Настраиваю частоту…';
  try {
    const response = await fetch('/api/666', { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Signal unavailable');
    const signal = await response.json();
    channel.textContent = `СИГНАЛ ${String(signal.index).padStart(2, '0')} / ${signal.title}`;
    message.textContent = signal.message;
  } catch {
    channel.textContent = 'ОРАКУЛ / ПОМЕХИ';
    message.textContent = 'Связь оборвалась. Попробуй поймать сигнал ещё раз.';
  } finally {
    receive.disabled = false;
  }
});
