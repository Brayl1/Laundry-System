import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Check, ImageUp, RotateCcw, Trash2 } from 'lucide-react'
import {
  checkLogo,
  COLOR_PRESETS,
  DEFAULT_BRANDING,
  HEX_COLOR,
  logoPathFromUrl,
  logoUrl as logoUrlFor,
  removeLogo,
  uploadLogo,
  useBranding,
  type Branding,
} from '@/shared/branding'
import { cn } from '@/shared/cn'
import { BrandMark } from '@/shared/layout/BrandMark'
import { Button, Card, ErrorNote, FadeIn, Input, PageHeader } from '@/shared/ui'
import { updateSettings } from './api'
import { PhonePreview } from './PhonePreview'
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
    logoUrl: branding.logoUrl,
  }))
  /** A new PNG picked but not saved yet; `values.logoUrl` holds its preview URL meanwhile. */
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoError, setLogoError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [savedVersion, setSavedVersion] = useState(0)
  const [hexText, setHexText] = useState(branding.color)
  const { saving, saved, error, run } = useSaveState()

  // Show the color across the app while choosing it; drop the preview when leaving unsaved.
  useEffect(() => {
    previewColor(values.color)
  }, [values.color, previewColor])
  useEffect(() => () => previewColor(null), [previewColor])

  // Free the preview of a picked file when it is replaced or the page closes.
  const previewUrl = logoFile ? values.logoUrl : null
  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  async function handleLogoPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const problem = await checkLogo(file)
    setLogoError(problem)
    if (problem) return
    setLogoFile(file)
    setValues((v) => ({ ...v, logoUrl: URL.createObjectURL(file) }))
  }

  function clearLogo() {
    setLogoFile(null)
    setLogoError(null)
    setValues((v) => ({ ...v, logoUrl: null }))
  }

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
    const oldPath = logoPathFromUrl(branding.logoUrl)
    const logoChanged = logoFile !== null || (values.logoUrl === null && oldPath !== null)
    run(async () => {
      const newPath = logoFile ? await uploadLogo(logoFile) : null
      try {
        await updateSettings({
          app_name: values.appName.trim(),
          app_tagline: values.tagline.trim(),
          brand_color: values.color,
          ...(logoChanged ? { logo_path: newPath } : {}),
        })
      } catch (err) {
        if (newPath) await removeLogo(newPath)
        throw err
      }
      if (logoChanged && oldPath) await removeLogo(oldPath)
      const next: Branding = {
        appName: values.appName.trim(),
        tagline: values.tagline.trim(),
        color: values.color,
        logoUrl: logoChanged ? (newPath ? logoUrlFor(newPath) : null) : branding.logoUrl,
      }
      setBranding(next)
      setLogoFile(null)
      setValues(next)
      setSavedVersion((n) => n + 1)
    })
  }

  function resetDefaults() {
    setValues(DEFAULT_BRANDING)
    setHexText(DEFAULT_BRANDING.color)
    setLogoFile(null)
    setLogoError(null)
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,48rem)_auto] xl:items-start">
      <div className="min-w-0">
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

          <Card title="Logo">
            <div className="flex flex-wrap items-center gap-4">
              <BrandMark size="lg" logoUrl={values.logoUrl} />
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" icon={<ImageUp className="size-3.5" />} onClick={() => fileInput.current?.click()}>
                    {values.logoUrl ? 'Replace logo' : 'Upload logo'}
                  </Button>
                  {values.logoUrl && (
                    <Button type="button" variant="outline" icon={<Trash2 className="size-3.5" />} onClick={clearLogo}>
                      Remove
                    </Button>
                  )}
                </div>
                <p className="text-xs text-slate-500">PNG only, up to 1 MB. A square logo with a transparent background looks best.</p>
                <input ref={fileInput} type="file" accept="image/png,.png" className="hidden" onChange={handleLogoPick} />
              </div>
            </div>
            <div className="mt-3">
              <ErrorNote message={logoError} />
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
                <BrandMark logoUrl={values.logoUrl} />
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
      <div className="hidden lg:block xl:sticky xl:top-6">
        <PhonePreview color={values.color} version={savedVersion} />
      </div>
    </div>
  )
}
