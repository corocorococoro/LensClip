import shared from '../tailwind.config.js';

// Build only the phone layout, including the components shared with Laravel.
export default {
    plugins: {
        tailwindcss: {
            ...shared,
            content: [
                './device/src/**/*.tsx',
                './resources/js/Components/{BrandMark,LocationMap,QuizFlipCard,ViewModeSwitcher,ui/EmptyState}.tsx',
            ],
            theme: { ...shared.theme, screens: {} },
        },
        autoprefixer: {},
    },
};
