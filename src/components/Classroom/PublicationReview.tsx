import { useLayoutEffect, useRef, type ReactNode } from 'react'
import './publication-review.css'

// The dialog lives inside the original form so validation and submission have
// one path. Only the explicit submit button in this dialog can publish.
export function PublicationReview({ t, children, cancel, primary, title = t('Publish this assignment?', '確定發佈這份作業？') }: {
  t: (en: string, zh: string) => string; children: ReactNode; cancel: () => void; primary: string
  title?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const popup = dialog.current!
    popup.showModal()
    // Close before React removes the dialog so focus returns to the opener.
    return () => popup.close()
  }, [])
  return <dialog ref={dialog} aria-label={title} className="publication-review" onCancel={cancel}>
    <h2>{title}</h2>
    {children}
    <div>
      <button type="button" onClick={cancel}>{t('Keep editing', '繼續編輯')}</button>
      <button type="submit" name="confirmPublication" className={primary}>{t('Confirm publication', '確認發佈')}</button>
    </div>
  </dialog>
}
