'use strict';

// Initialize each public photo gallery independently so navigation in one
// project or business gallery cannot change another gallery's position.
document.querySelectorAll('[data-field-gallery]').forEach(gallery => {
    const track = gallery.querySelector('.field-gallery-track');
    const slides = [...gallery.querySelectorAll('.field-gallery-slide')];
    const count = gallery.querySelector('.field-gallery-count');

    // Find the slide nearest the current horizontal scroll position.
    const current = () => {
        const x = track.scrollLeft;
        let index = 0;
        let best = Infinity;
        slides.forEach((slide, i) => {
            const distance = Math.abs(slide.offsetLeft - slides[0].offsetLeft - x);
            if (distance < best) {
                best = distance;
                index = i;
            }
        });
        return index;
    };

    // Clamp navigation to the first and last photos and respect reduced motion.
    const move = delta => {
        const next = Math.max(0, Math.min(slides.length - 1, current() + delta));
        slides[next].scrollIntoView({
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                ? 'instant' : 'smooth',
            block: 'nearest',
            inline: 'start'
        });
    };
    gallery.querySelector('[data-gallery-prev]')?.addEventListener('click', () => move(-1));
    gallery.querySelector('[data-gallery-next]')?.addEventListener('click', () => move(1));

    // Update the counter at most once per animation frame while scrolling.
    let pending = false;
    track.addEventListener('scroll', () => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => {
            count.textContent = `Photo ${current() + 1} of ${slides.length}`;
            pending = false;
        });
    }, { passive: true });
});
