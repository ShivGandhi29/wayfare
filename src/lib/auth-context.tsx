import type { Session } from '@supabase/supabase-js'
import { createContext, type PropsWithChildren, useContext, useEffect, useState } from 'react'

import { isPreviewMode, loadPreviewMode, PREVIEW_USER_ID, setPreviewMode } from './preview-mode'
import { ensureProfile } from './profile'
import { supabase } from './supabase'

type AuthContextValue = {
  session: Session | null
  isLoading: boolean
  /** True when this session is a fake, screens-only preview with no backend behind it. */
  isPreview: boolean
  enterPreviewMode: () => void
  exitPreviewMode: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

/**
 * Shaped to satisfy the real Session/User types so every screen that reads
 * session.user.id works unmodified -- the fake-ness is entirely in where
 * this object comes from (never a real Supabase response), not its shape.
 */
function makePreviewSession(): Session {
  return {
    access_token: 'preview',
    refresh_token: 'preview',
    expires_in: 60 * 60 * 24 * 365,
    token_type: 'bearer',
    user: {
      id: PREVIEW_USER_ID,
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: new Date().toISOString(),
    },
  }
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isPreview, setIsPreview] = useState(false)

  useEffect(() => {
    loadPreviewMode().then((preview) => {
      if (preview) {
        setIsPreview(true)
        setSession(makePreviewSession())
        setIsLoading(false)
        return
      }

      supabase.auth.getSession().then(({ data }) => {
        setSession(data.session)
        setIsLoading(false)
        if (data.session) {
          ensureProfile(data.session.user.id)
        }
      })
    })

    // Always subscribed, even in preview mode -- entering/exiting preview
    // never touches real Supabase auth, so this fires at most for a real
    // session left over from before preview mode was turned on. The guard
    // just makes sure that stray event can't clobber a live preview.
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (isPreviewMode()) return
      setSession(nextSession)
      if (nextSession) {
        ensureProfile(nextSession.user.id)
      }
    })

    return () => subscription.subscription.unsubscribe()
  }, [])

  function enterPreviewMode() {
    setPreviewMode(true)
    setIsPreview(true)
    setSession(makePreviewSession())
    setIsLoading(false)
  }

  function exitPreviewMode() {
    setPreviewMode(false)
    setIsPreview(false)
    setSession(null)
  }

  return (
    <AuthContext.Provider value={{ session, isLoading, isPreview, enterPreviewMode, exitPreviewMode }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return ctx
}
