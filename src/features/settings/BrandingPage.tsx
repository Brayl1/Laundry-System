import { useEffect, useState, type FormEvent } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { COLOR_PRESETS, DEFAULT_BRANDING, HEX_COLOR, useBranding, type Branding } from '@/shared/branding'
import { cn } from '@/shared/cn'
import { BrandMark } from '@/shared/layout/BrandMark'
import { Button, Card, ErrorNote, FadeIn, Input, PageHeader } from '@/shared/ui'
import { updateSettings } from './api'
import { SavedNote } from './SavedNote'
import { useSaveState } from './useSaveState'

/** Admin: the web app's name, tagline and main color. Applies everywhere, including the login page. */
export function BrandingPage() {
  const branding = useBranding()
  const { setBranding, previewColor } = branding
  const [values, setValues] = useState<Branding>(() => ({
    appName: branding.appName,
    tagline: branding.tagline,
    color: branding.color,
  }))
  const [hexText, setHexText] = useState(branding.color)
  const { saving, saved, error, run } = useSaveState()

  // Show the color across the app while choosing it; drop the preview when leaving unsaved.
  useEffect(() => {
    previewColor(values.color)
  }, [values.color, previewColor])
  useEffect(() => () => previewColor(null), [previewColor])

  function pickColor(color: string) {
    setValues((v) => ({ ...v, color: color.toLowerCase() }))
    setHexText(color.toLowerCase())
  }

  function handleHexText(text: string) {
    const withHash = text.startsWith('#') ? text : `#${text}`
    setHexText(withHash)
    if (HEX_COLOR.test(withHash)) setValues((v) => ({ ...v, color: withHash.toLowerCase() }))
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const next: Branding = { appName: values.appName.trim(), tagline: values.tagline.trim(), color: values.color }
    run(async () => {
      await updateSettings({ app_name: next.appName, app_tagline: next.tagline, brand_color: next.color })
      setBranding(next)
    })
  }

  function resetDefaults() {
    setValues(DEFAULT_BRANDING)
    setHexText(DEFAULT_BRANDING.color)
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Branding" subtitle="The name, tagline and color of this web app. Shown on every screen and the login page." />
      <FadeIn>
        <form onSubmit={handleSubmit} className="space-y-6">
          <Card title="Name & tagline">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Web name"
                value={values.appName}
                maxLength={40}
                placeholder={DEFAULT_BRANDING.appName}
                onChange={(e) => setValues((v) => ({ ...v, appName: e.target.value }))}
                required
              />
              <Input
                label="Tagline"
                value={values.tagline}
                maxLength={80}
                placeholder={DEFAULT_BRANDING.tagline}
                onChange={(e) => setValues((v) => ({ ...v, tagline: e.target.value }))}
              />
            </div>
          </Card>

          <Card title="Color">
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Preset colors">
                {COLOR_PRESETS.map((c) => {
                  const active = values.color.toLowerCase() === c
                  return (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={c}
                      onClick={() => pickColor(c)}
                      className={cn(
                        'flex size-9 items-center justify-center rounded-full text-white ring-offset-2 transition',
                        active ? 'ring-2 ring-slate-900' : 'hover:scale-110',
                      )}
                      style={{ backgroundColor: c }}
                    >
                      {active && <Check className="size-4" aria-hidden />}
                    </button>
                  )
                })}
              </div>
              <div className="flex items-end gap-3">
                <label className="space-y-1.5">
                  <span className="block text-sm font-medium text-slate-800">Custom</span>
                  <input
                    type="color"
                    value={values.color}
                    onChange={(e) => pickColor(e.target.value)}
                    className="h-10 w-14 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
                  />
                </label>
                <div className="w-36">
                  <Input
                    label="Hex code"
                    value={hexText}
                    maxLength={7}
                    onChange={(e) => handleHexText(e.target.value.trim())}
                    error={HEX_COLOR.test(hexText) ? undefined : 'Use #rrggbb'}
                    className="font-mono"
                  />
                </div>
              </div>
            </div>
          </Card>

          <Card title="Preview">
            <div className="flex flex-wrap items-center gap-6">
              <div className="flex items-center gap-3">
                <BrandMark />
                <div className="leading-tight">
                  <p className="font-medium text-slate-900">{values.appName.trim() || DEFAULT_BRANDING.appName}</p>
                  <p className="text-xs text-slate-500">{values.tagline.trim() || '—'}</p>
                </div>
              </div>
              <span className="inline-flex h-9 items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white">Button</span>
              <span className="rounded-full bg-blue-100 px-2.5 py-1 text-xs font-medium text-blue-700">Badge</span>
              <span className="text-sm font-medium text-blue-600">Link</span>
            </div>
          </Card>

          <ErrorNote message={error} />
          <div className="flex items-center gap-3">
            <Button type="submit" loading={saving} disabled={!values.appName.trim()}>
              Save branding
            </Button>
            <Button type="button" variant="outline" icon={<RotateCcw className="size-3.5" />} onClick={resetDefaults}>
              Reset to default
            </Button>
            <SavedNote show={saved} />
          </div>
        </form>
      </FadeIn>
    </div>
  )
}
