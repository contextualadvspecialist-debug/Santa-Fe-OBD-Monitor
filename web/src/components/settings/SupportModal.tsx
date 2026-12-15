import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Coffee, X } from 'lucide-react';
import supportQrImg from '../../assets/cloudtips-qr.png';

export const APP_VERSION = 'v1.0';
export const SUPPORT_URL_DISPLAY = 'pay.cloudtips.ru/p/b520bcbb';

interface SupportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SupportModal({ isOpen, onClose }: SupportModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      data-testid="support-backdrop"
      className="sm3-support-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="support-modal-title"
        data-testid="support-modal"
        className="sm3-support-dialog"
      >
        <header className="sm3-support-header">
          <div className="sm3-support-title-wrap">
            <span className="sm3-support-icon-badge" aria-hidden="true">
              <Coffee strokeWidth={1.9} />
            </span>
            <h2 id="support-modal-title" className="sm3-support-title">
              О ПРИЛОЖЕНИИ И ПОДДЕРЖКА
            </h2>
            <span className="sm3-support-version font-telemetry tabular-nums">
              {APP_VERSION}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно о приложении"
            data-testid="support-close-top"
            className="sm3-support-close-btn"
          >
            <X strokeWidth={2} aria-hidden="true" />
          </button>
        </header>

        <div className="sm3-support-body">
          <div className="sm3-support-left">
            <div className="sm3-support-intro">
              <p className="sm3-support-app-name">Santa Fe OBD Monitor</p>
              <p className="sm3-support-app-sub">
                Hyundai Santa Fe III · ELM327 CAN
              </p>
              <p className="sm3-support-copy">
                Приложение полностью бесплатное, без рекламы и подписок. Если
                оно помогает следить за температурой АКПП, моточасами и
                здоровьем авто — можно угостить автора чаем.
              </p>
            </div>

            <div className="sm3-support-pay-card">
              <div className="sm3-support-pay-head">
                <span className="sm3-support-cloudtips-badge">
                  <span
                    className="sm3-support-cloudtips-dot"
                    aria-hidden="true"
                  />
                  CloudTips
                </span>
                <span className="sm3-support-pay-methods">
                  СБП · SberPay · T-Pay · любые карты
                </span>
              </div>
              <div className="sm3-support-link-row">
                <span className="sm3-support-link-label">Ссылка:</span>
                <span className="sm3-support-link-value font-telemetry tabular-nums">
                  {SUPPORT_URL_DISPLAY}
                </span>
              </div>
            </div>
          </div>

          <div className="sm3-support-right">
            <div className="sm3-support-qr-card">
              <img
                src={supportQrImg}
                alt="QR-код CloudTips для поддержки проекта"
                width={820}
                height={820}
                className="sm3-support-qr-img"
              />
              <span className="sm3-support-qr-caption">CloudTips · QR</span>
            </div>
            <p className="sm3-support-qr-hint">
              <Camera strokeWidth={1.9} aria-hidden="true" />
              <span>Наведите камеру смартфона</span>
            </p>
          </div>
        </div>

        <footer className="sm3-support-footer">
          <span className="sm3-support-footer-note">
            <span className="sm3-support-footer-dot" aria-hidden="true" />
            <span>Спасибо за поддержку проекта</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            data-testid="support-close-footer"
            className="sm3-support-footer-close"
          >
            Закрыть
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
