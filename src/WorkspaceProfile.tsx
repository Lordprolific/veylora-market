import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Compass, Gem, Moon, Orbit, Sparkles, Upload, X } from 'lucide-react'
import { cleanWorkspaceName, makeWorkspaceAvatar, workspaceIcons, workspaceThemes, type WorkspaceIcon, type WorkspaceProfile, type WorkspaceTheme } from './lib/workspace-profile'
import './workspace-profile.css'
import './workspace-appearance.css'

const iconLabels: Record<WorkspaceIcon,string> = { veylora:'VeyLora', orbit:'Orbit', moon:'Moon', spark:'Spark', gem:'Gem', compass:'Compass' }
const themeNames: Record<WorkspaceTheme,string> = { classic:'Classic', graphite:'Graphite', porcelain:'Porcelain' }
const icons = { orbit:Orbit, moon:Moon, spark:Sparkles, gem:Gem, compass:Compass }

export function WorkspaceAvatar({ profile, className = '' }: { profile: WorkspaceProfile; className?: string }) {
  const Icon = profile.icon !== 'veylora' ? icons[profile.icon] : null
  return <span className={`vy-profile-avatar vy-profile-avatar-${profile.icon} ${className}`} aria-hidden="true">
    {profile.photo ? <img src={profile.photo} alt="" />
      : Icon ? <Icon strokeWidth={1.55} />
      : <img className="vy-profile-brand-image" src="/veylora-mark.svg" alt="" />}
  </span>
}

export default function WorkspaceProfileEditor({ profile, storageKey, onSave, onClose, onThemePreview }: {
  profile: WorkspaceProfile; storageKey: string; onSave: (profile: WorkspaceProfile) => void; onClose: () => void; onThemePreview: (theme: WorkspaceTheme) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(profile)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const panel = dialog.current
    if (panel && !panel.open) panel.showModal()
  }, [])

  async function upload(file?: File) {
    if (!file) return
    setProcessing(true); setError('')
    try {
      const photo = await makeWorkspaceAvatar(file)
      setDraft(value => ({ ...value, photo }))
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not open this image.')
    } finally { setProcessing(false) }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    if (processing) return
    const clean = { ...draft, name: cleanWorkspaceName(draft.name) }
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(clean))
    } catch {
      setError('Your browser couldn’t save this profile on this device.')
      return
    }
    onSave(clean)
    dialog.current?.close()
  }

  return <dialog ref={dialog} id="vy-workspace-profile-editor" className="vy-profile-dialog"
    aria-labelledby="vy-workspace-profile-title" onClose={onClose}
    onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
    <form className="vy-profile-form" onSubmit={save}>
      <div className="vy-profile-dialog-head">
        <div><span>YOUR WORKSPACE</span><h2 id="vy-workspace-profile-title">Edit profile</h2></div>
        <button className="vy-profile-close" type="button" aria-label="Close profile editor" onClick={() => dialog.current?.close()}><X size={20} /></button>
      </div>
      <div className="vy-profile-preview">
        <WorkspaceAvatar profile={draft} />
        <div><span>GREETING PREVIEW</span><strong>{cleanWorkspaceName(draft.name) ? `Welcome, ${cleanWorkspaceName(draft.name)}` : 'Welcome to your workspace'}</strong></div>
      </div>
      <label className="vy-profile-name">Display name<input autoFocus value={draft.name} onChange={e => setDraft(p => ({ ...p, name:e.target.value }))} placeholder="Enter a display name" maxLength={64} autoComplete="off" /></label>
      <fieldset className="vy-profile-options">
        <legend>Choose an avatar</legend>
        <div>{workspaceIcons.map(icon => <button type="button" key={icon} aria-label={iconLabels[icon]} title={iconLabels[icon]}
          aria-pressed={!draft.photo && draft.icon === icon} disabled={processing}
          onClick={() => { setDraft(p => ({ ...p, icon, photo:null })); setError('') }}>
          <WorkspaceAvatar profile={{ name:'', icon, photo:null, theme:draft.theme }} />
        </button>)}</div>
      </fieldset>
      <div className="vy-profile-upload-row">
        <label className="vy-profile-upload">
          <input type="file" aria-label="Upload photo" accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/heic,image/heif,.heic,.heif" disabled={processing}
            onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void upload(file) }} />
          <Upload size={16} aria-hidden="true" />{processing ? 'Preparing photo…' : 'Upload photo'}
        </label>
        {draft.photo && <button type="button" className="vy-profile-remove" onClick={() => setDraft(p => ({ ...p, photo:null }))} disabled={processing}>Remove photo</button>}
      </div>
      <fieldset className="vy-profile-appearance">
        <legend>Appearance</legend>
        <div className="vy-profile-theme-swatches">
          {workspaceThemes.map(theme => <button key={theme} type="button" aria-pressed={draft.theme === theme} data-swatch={theme}
            onClick={() => { setDraft(p => ({ ...p, theme })); onThemePreview(theme) }}>
            <span className="vy-profile-theme-sample" aria-hidden="true"><i /><b /><i /></span>
            <span>{themeNames[theme]}</span>
          </button>)}
        </div>
        <p>Tap a theme to preview it. Save to keep it.</p>
      </fieldset>
      <p className="vy-profile-privacy">Profile and appearance are saved for this wallet in this browser only.</p>
      {error && <p role="alert" className="vy-profile-error">{error}</p>}
      <div className="vy-profile-actions">
        <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="submit" className="vy-profile-save" disabled={processing}>Save profile</button>
      </div>
    </form>
  </dialog>
}
