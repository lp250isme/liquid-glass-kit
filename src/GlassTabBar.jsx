import React, { useEffect, useRef } from 'react';
import { attachGlassLens } from './lens.js';

/**
 * A floating glass tab bar that behaves like iOS 26's: tap, or hold and drag the lens to another tab.
 * items: [{ id, label, icon, href? }] — with `href` an item is a link, and onChange may still preventDefault it.
 */
export default function GlassTabBar({ items, value, onChange, vertical = false, className, style, ...rest }) {
    const host = useRef(null);
    const lens = useRef(null);

    useEffect(() => {
        lens.current = attachGlassLens(host.current, { itemSelector: '.lg-tabbar__item', activeSelector: '[aria-current="page"]' });
        return () => lens.current?.destroy();
    }, []);

    // Another set of items, or the other axis, moves them without changing the current one.
    useEffect(() => {
        lens.current?.sync(false);
    }, [items, vertical]);

    return (
        <nav
            ref={host}
            className={['lg-tabbar', vertical && 'lg-tabbar--vertical', className].filter(Boolean).join(' ')}
            style={{ '--lg-items': items.length, ...style }}
            {...rest}
        >
            <div className="lg-tabbar__items" data-glass-items="">
            {items.map(({ id, label, icon, href }) => {
                const Item = href ? 'a' : 'button';
                return (
                    <Item
                        key={id}
                        {...(href ? { href, draggable: false } : { type: 'button' })}
                        className="lg-tabbar__item"
                        aria-current={id === value ? 'page' : undefined}
                        onClick={(e) => onChange?.(id, e)}
                    >
                        <span className="lg-tabbar__icon" aria-hidden="true">{icon}</span>
                        <span className="lg-tabbar__label">{label}</span>
                    </Item>
                );
            })}
            </div>
        </nav>
    );
}
