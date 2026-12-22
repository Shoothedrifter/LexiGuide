import type { ReactNode } from 'react'
import wordmark from '../../assets/brand/lexiguide-logo.svg'
import mark from '../../assets/brand/lexiguide-favicon.svg'
import './brand.css'

export function BrandLogo({ compactOnMobile = false }: { compactOnMobile?: boolean }) {
  return (
    <picture className={compactOnMobile ? 'brand-logo brand-logo-adaptive' : 'brand-logo'}>
      {compactOnMobile && <source media="(max-width: 740px)" srcSet={mark} width={64} height={64} />}
      <img src={wordmark} alt="LexiGuide" width={280} height={64} />
    </picture>
  )
}

export function BrandedPage({ children }: { children: ReactNode }) {
  return (
    <div className="branded-page">
      <header className="branded-page-header">
        <BrandLogo />
      </header>
      {children}
    </div>
  )
}
