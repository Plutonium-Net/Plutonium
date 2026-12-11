import { useEffect, useState } from 'react'
import ShinyText from '@/components/shiny-text/shiny-text'
import { useAccount } from '@/hooks/use-account'
import { useEco } from '@/hooks/use-eco'
import './home-greeting.css'

const GREETINGS_URL = '/data/greetings.json'
const DEFAULT_GREETING = 'Welcome back'

function pickGreeting(list: unknown) {
  if (!Array.isArray(list)) return null
  const options = list.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  if (options.length === 0) return null
  return options[Math.floor(Math.random() * options.length)]
}

/* The hello line and the name, above the search bar on the home screen. */
export default function HomeGreeting() {
  const { user } = useAccount()
  const eco = useEco()
  const [greeting, setGreeting] = useState(DEFAULT_GREETING)

  useEffect(() => {
    let alive = true
    void fetch(GREETINGS_URL)
      .then((res) => (res.ok ? res.json() : null))
      .then((list: unknown) => {
        const choice = pickGreeting(list)
        if (alive && choice) setGreeting(choice)
      })
      .catch(() => {
      })
    return () => {
      alive = false
    }
  }, [])

  if (!user) return null

  const name = user.displayName || user.email?.split('@')[0] || 'Account'

  return (
    <div className="home-greeting">
      <ShinyText
        className="home-greeting__hello"
        text={greeting}
        color="#b5b5b5"
        shineColor="#ffffff"
        speed={5}
        shineWidth={19}
        softness={0.8}
        trigger="loop"
        bands={3}
        direction="right"
        disabled={!eco.shimmer}
      />
      <ShinyText
        className="home-greeting__name"
        text={`${name.split(/\s+/)[0]}.`}
        color="#b5b5b5"
        shineColor="#ffffff"
        speed={5}
        shineWidth={19}
        softness={0.8}
        trigger="loop"
        bands={3}
        direction="right"
        disabled={!eco.shimmer}
      />
    </div>
  )
}
