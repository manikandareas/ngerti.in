export type PersonalBillingSummary = {
  sandbox?: boolean
  canCheckout: boolean
  pending: boolean
  failed: boolean
  portal: boolean
  status: string | null
  cancelAtEnd: boolean
  periodEnd: string | null
  orders: {
    id: string
    delivery?: 'granted' | 'held' | 'review' | 'reversed' | 'expired'
    date: string
    status: string
    total: number
    tax: number
    refunded: number
    receipt?: string
    retry: string | null
  }[]
}
