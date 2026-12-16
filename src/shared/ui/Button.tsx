import { forwardRef, type ReactNode } from 'react'
import { motion, type HTMLMotionProps } from 'motion/react'
import { Loader2 } from 'lucide-react'
import { cn } from '../cn'

type Variant = 'primary' | 'blue' | 'success' | 'outline' | 'ghost' | 'danger' | 'ghostDanger'
type Size = 'sm' | 'md' | 'lg'

const variants: Record<Variant, string> = {
  primary: 'bg-slate-950 text-white hover:bg-slate-800 disabled:bg-slate-400',
  blue: 'bg-blue-600 text-white hover:bg-blue-700 disabled:bg-blue-300',
  success: 'bg-green-600 text-white hover:bg-green-700 disabled:bg-green-300',
  outline: 'border border-slate-200 bg-white text-slate-900 hover:bg-slate-50 disabled:text-slate-400',
  ghost: 'text-slate-700 hover:bg-slate-100 disabled:text-slate-400',
  danger: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-red-300',
  ghostDanger: 'text-red-700 hover:bg-red-50 disabled:text-slate-400',
}

const sizes: Record<Size, string> = {
  sm: 'min-h-9 py-1.5 px-3 text-xs gap-1.5',
  md: 'min-h-10 py-2 px-4 text-sm gap-2',
  lg: 'min-h-12 py-2 px-5 text-sm gap-2',
}

export interface ButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: Variant
  size?: Size
  loading?: boolean
  icon?: ReactNode
  fullWidth?: boolean
  children?: ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, icon, fullWidth, disabled, className, children, type = 'button', ...rest },
  ref,
) {
  const inactive = disabled || loading
  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={inactive}
      whileHover={inactive ? undefined : { scale: 1.02 }}
      whileTap={inactive ? undefined : { scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 500, damping: 30 }}
      className={cn(
        // min-h, not h: a label that wraps makes the button taller instead of spilling out of it.
        'inline-flex items-center justify-center rounded-lg text-center leading-tight font-medium transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500',
        'disabled:cursor-not-allowed',
        variants[variant],
        sizes[size],
        fullWidth && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </motion.button>
  )
})
