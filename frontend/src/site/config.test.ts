import { expect, it } from 'vitest'
import { SITE } from './config'

// без приватного каналу для скарг сайт публікувати не можна: CI та збірка сайту зупиняться тут
it('вказано пошту для виправлень', () => {
  expect(SITE.contactEmail).toMatch(/^[^@\s]+@[^@\s]+\.[^@\s]+$/)
})
