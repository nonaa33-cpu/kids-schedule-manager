revoke all on table public.reward_wallets, public.daily_reward_awards, public.reward_events, public.reward_event_awards from anon;
revoke truncate, references, trigger on table public.reward_wallets, public.daily_reward_awards, public.reward_events, public.reward_event_awards from authenticated;
grant select, insert, update, delete on table public.reward_wallets, public.daily_reward_awards, public.reward_events, public.reward_event_awards to authenticated;
grant all on table public.reward_wallets, public.daily_reward_awards, public.reward_events, public.reward_event_awards to service_role;
