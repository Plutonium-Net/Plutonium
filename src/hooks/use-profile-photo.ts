import { useEffect, useRef, useState } from 'react'
import { loadProfilePhoto, saveProfilePhoto, type CloudUser } from '@/lib/cloud-store'

const AVATAR_KEY = 'plu_avatar_'

/* The account photo: the cached copy first, then the synced one, and a picked
   file is squared off, shrunk and saved back to the cloud. */
export function useProfilePhoto(user: CloudUser | null) {
  const [photo, setPhoto] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!user) {
      setPhoto('')
      return
    }
    let alive = true
    let cached = ''
    try {
      cached = localStorage.getItem(`${AVATAR_KEY}${user.uid}`) ?? ''
    } catch {
      cached = ''
    }
    setPhoto(cached || user.photoUrl || '')
    void loadProfilePhoto().then((remote) => {
      if (!alive || !remote) return
      setPhoto(remote)
      try {
        localStorage.setItem(`${AVATAR_KEY}${user.uid}`, remote)
      } catch {
      }
    })
    return () => {
      alive = false
    }
  }, [user])

  function pickPhoto(file: File | undefined) {
    if (!file || !file.type.startsWith('image/') || !user) return
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      const size = 256
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const context = canvas.getContext('2d')
      if (!context) return
      const edge = Math.min(image.width, image.height)
      context.drawImage(image, (image.width - edge) / 2, (image.height - edge) / 2, edge, edge, 0, 0, size, size)
      let dataUrl = ''
      try {
        dataUrl = canvas.toDataURL('image/webp', 0.82)
      } catch {
        dataUrl = ''
      }
      if (!dataUrl || dataUrl.length > 90_000) dataUrl = canvas.toDataURL('image/jpeg', 0.8)
      setPhoto(dataUrl)
      try {
        localStorage.setItem(`${AVATAR_KEY}${user.uid}`, dataUrl)
      } catch {
      }
      void saveProfilePhoto(dataUrl).catch(() => {
      })
    }
    image.onerror = () => URL.revokeObjectURL(url)
    image.src = url
  }

  return { photo, fileRef, pickPhoto }
}
