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
    input: { variants: { size: { md: { leadingIcon: 'size-4' } } } }
  }
})
