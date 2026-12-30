export default defineAppConfig({
  ui: {
    colors: {
      // Same as the website
      primary: 'petrol',
      neutral: 'slate'
    },
    button: {
      variants: { size: { md: { leadingIcon: 'size-4', trailingIcon: 'size-4' } } },
      compoundVariants: [
        { color: 'primary' as const, variant: 'solid' as const, class: 'bg-(--button) text-white hover:bg-(--button-hover) active:bg-(--button-hover) disabled:bg-(--button) aria-disabled:bg-(--button)' }
      ]
    },
    // The default is larger text below 768 px, so that a phone does not zoom in
    input: { variants: { size: { md: { base: 'text-sm/5', leadingIcon: 'size-4' } } } },
    select: { variants: { size: { md: { base: 'text-sm/5' } } } },
    inputNumber: { variants: { size: { md: 'text-sm/5' } } }
  }
})
