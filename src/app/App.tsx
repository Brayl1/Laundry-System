import { RouterProvider } from 'react-router-dom'
import { MotionConfig } from 'motion/react'
import { AuthProvider } from '@/features/auth'
import { BrandingProvider } from '@/shared/branding'
import { router } from './router'

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <BrandingProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </BrandingProvider>
    </MotionConfig>
  )
}
