import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { songService } from '../services/songService.ts'
import type { UpdateSongInput } from '../types/song.ts'

export const songKeys = {
  all: ['songs'] as const,
  lists: () => [...songKeys.all, 'list'] as const,
  list: (includeHidden: boolean) =>
    [...songKeys.lists(), includeHidden ? 'admin' : 'public'] as const,
  details: () => [...songKeys.all, 'detail'] as const,
  detail: (id: string, includeHidden: boolean) =>
    [...songKeys.details(), id, includeHidden ? 'admin' : 'public'] as const,
  stats: () => [...songKeys.all, 'stats'] as const,
}

export function useSongs(includeHidden = false) {
  return useQuery({
    queryKey: songKeys.list(includeHidden),
    queryFn: () => songService.list({ includeHidden }),
  })
}

export function useSong(id: string | undefined, includeHidden = false) {
  return useQuery({
    queryKey: songKeys.detail(id ?? '', includeHidden),
    queryFn: () => songService.get(id ?? '', { includeHidden }),
    enabled: Boolean(id),
  })
}

export function useUpdateSong() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateSongInput) => songService.update(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: songKeys.all })
    },
  })
}

export function useDeleteSong() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => songService.delete(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: songKeys.all })
    },
  })
}

export function useSongStats() {
  return useQuery({
    queryKey: songKeys.stats(),
    queryFn: () => songService.getStats(),
  })
}
