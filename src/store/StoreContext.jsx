import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { DEFAULT_DESIGN, QTY_MAX } from '../data/options.js'
import { normalizeDesign } from '../lib/design.js'
import { cartCount } from '../lib/price.js'

// 장바구니·로그인 상태·저장한 디자인은 브라우저(localStorage)에 보관
// 만들던 디자인(draft)은 지금 탭(sessionStorage)에만 보관: 새로고침하면 남고, 사이트를 새로 열면 새 보드로 시작
const STORAGE_KEY = 'fitsup'
const DRAFT_KEY = 'fitsup-draft'

// 만들던 보드를 이어 가는 페이지: 보드 만들기, 로그인(하던 일 이어서), 바로 결제
// 이 밖의 페이지로 나가면 만들던 보드는 처음 상태로 돌아감 (다시 들어오면 새 보드)
const KEEP_DRAFT_PATHS = ['/build', '/login', '/checkout']

const INITIAL = {
  draft: DEFAULT_DESIGN,
  cart: [],
  designs: [],
  loggedIn: false,
  pending: null, // 로그인하러 가기 전에 하던 일: 'save' | 'image' | 'cart' | 'review'
  buyNow: null, // 주문하기(바로 결제)로 고른 보드 { id, design } — 장바구니와 따로 결제
  lastOrderCount: 0,
  lastOrder: null, // { count, total, payLabel }
  myReviews: [], // 내가 쓴 리뷰
  helped: [], // 도움돼요를 누른 리뷰 id
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const saved = raw ? JSON.parse(raw) : {}
    const rawDraft = sessionStorage.getItem(DRAFT_KEY)
    // 예전 버전이 localStorage에 남긴 draft는 쓰지 않음
    const draft = rawDraft ? normalizeDesign(JSON.parse(rawDraft)) : DEFAULT_DESIGN
    return { ...INITIAL, ...saved, draft }
  } catch {
    return INITIAL
  }
}

let seq = 0
function newId() {
  seq += 1
  return `${Date.now().toString(36)}-${seq}`
}

const StoreContext = createContext(null)

export function StoreProvider({ children }) {
  const [state, setState] = useState(load)
  const [toast, setToast] = useState(null)
  const timer = useRef(null)

  useEffect(() => {
    try {
      const { draft, ...rest } = state
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rest))
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    } catch {
      // 저장소를 쓸 수 없는 환경이면 화면 안에서만 유지
    }
  }, [state])

  // 보드 만들기에서 다른 페이지로 나가면 만들던 보드를 처음 상태로 되돌림
  // (로그인하러 가거나 바로 결제로 갈 때는 유지, 내 디자인에서 '이어서 꾸미기'는 setDraft로 따로 불러옴)
  const { pathname } = useLocation()
  useEffect(() => {
    if (KEEP_DRAFT_PATHS.includes(pathname)) return
    setState((s) => (s.draft === DEFAULT_DESIGN ? s : { ...s, draft: DEFAULT_DESIGN }))
  }, [pathname])

  const hideToast = useCallback(() => {
    clearTimeout(timer.current)
    setToast(null)
  }, [])

  // 화면 아래 알림: 6초 동안 표시
  const showToast = useCallback((t) => {
    clearTimeout(timer.current)
    setToast({ ...t, key: newId() })
    timer.current = setTimeout(() => setToast(null), 6000)
  }, [])

  useEffect(() => () => clearTimeout(timer.current), [])

  const actions = useMemo(
    () => ({
      updateDraft: (patch) => setState((s) => ({ ...s, draft: { ...s.draft, ...patch } })),
      setDraft: (design) => setState((s) => ({ ...s, draft: normalizeDesign(design) })),
      resetDraft: () => setState((s) => ({ ...s, draft: DEFAULT_DESIGN })),
      addToCart: (design) =>
        setState((s) => ({ ...s, cart: [...s.cart, { id: newId(), design: { ...design }, qty: 1 }] })),
      setQty: (id, qty) =>
        setState((s) => ({
          ...s,
          cart: s.cart.map((it) => (it.id === id ? { ...it, qty: Math.max(1, Math.min(QTY_MAX, qty)) } : it)),
        })),
      removeFromCart: (id) => setState((s) => ({ ...s, cart: s.cart.filter((it) => it.id !== id) })),
      // 주문하기(바로 결제): 장바구니에 담지 않고 이 보드만 결제
      startBuyNow: (design) => setState((s) => ({ ...s, buyNow: { id: newId(), design: { ...design }, qty: 1 } })),
      // now: 바로 결제였으면 장바구니는 그대로 두고 바로 결제 보드만 비움
      // 결제를 마치면 만들던 보드도 처음 상태로 (다시 보드 만들기를 누르면 새로 시작)
      completeOrder: (order, { now = false } = {}) =>
        setState((s) =>
          now
            ? { ...s, lastOrderCount: 1, lastOrder: order ?? null, buyNow: null, draft: DEFAULT_DESIGN }
            : { ...s, lastOrderCount: cartCount(s.cart), lastOrder: order ?? null, cart: [], draft: DEFAULT_DESIGN },
        ),
      addReview: (review) => setState((s) => ({ ...s, myReviews: [{ id: newId(), ...review }, ...s.myReviews] })),
      removeReview: (id) => setState((s) => ({ ...s, myReviews: s.myReviews.filter((r) => r.id !== id) })),
      toggleHelped: (id) =>
        setState((s) => ({
          ...s,
          helped: s.helped.includes(id) ? s.helped.filter((x) => x !== id) : [...s.helped, id],
        })),
      saveDesign: (design) =>
        setState((s) => ({ ...s, designs: [...s.designs, { id: newId(), design: { ...design } }] })),
      removeDesign: (id) => setState((s) => ({ ...s, designs: s.designs.filter((d) => d.id !== id) })),
      login: () => setState((s) => ({ ...s, loggedIn: true })),
      logout: () => setState((s) => ({ ...s, loggedIn: false })),
      setPending: (pending) => setState((s) => ({ ...s, pending })),
    }),
    [],
  )

  const value = useMemo(
    () => ({ ...state, ...actions, toast, showToast, hideToast }),
    [state, actions, toast, showToast, hideToast],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

// eslint-disable-next-line react/only-export-components
export function useStore() {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore는 StoreProvider 안에서 써야 해요.')
  return ctx
}
