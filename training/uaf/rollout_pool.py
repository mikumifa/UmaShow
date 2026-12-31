"""Read-only parallel continuations for one on-policy PPO batch."""
import copy
import ctypes as ct
import os
import time
from concurrent.futures import ThreadPoolExecutor, wait

import numpy as np
from numpy.ctypeslib import ndpointer
import torch

from tree import _Predict


def cpu_sets(spec, gpus):
    """One explicit Linux CPU list per visible GPU, in CUDA device order."""
    if not spec:
        return [None] * gpus
    groups = []
    allowed = os.sched_getaffinity(0)
    for group in spec.split(";"):
        selected = set()
        for token in group.split(","):
            lo, sep, hi = token.partition("-")
            a, b = int(lo), int(hi if sep else lo)
            if not 0 <= a <= b <= max(allowed):
                raise ValueError("Invalid CPU range")
            selected.update(range(a, b+1))
        if not selected <= allowed or any(selected & prior for prior in groups):
            raise ValueError("Overlapping or unavailable rollout CPUs")
        groups.append(selected)
    if len(groups) != gpus:
        raise ValueError("Expected one CPU group per GPU")
    return groups


class _Worker:
    """One CUDA graph per stream. Only the simulator advances the RNG."""

    @torch.no_grad()
    def __init__(self, source, index, batch, replica=None, cpus=None):
        self.device = torch.device("cuda", index)
        self.batch = batch
        with torch.cuda.device(self.device):
            self.shared = replica is not None
            self.net = replica if self.shared else (source if index == 0 else copy.deepcopy(source).to(self.device))
            forward = self.net.rollout_policy if self.shared else self.net
            self.stream = torch.cuda.Stream(device=self.device)
            self.x = torch.zeros((batch, 2249), device=self.device)
            self.graph = torch.cuda.CUDAGraph()
            self.stream.wait_stream(torch.cuda.current_stream())
            with torch.cuda.stream(self.stream):
                # Capture casts from the live parameters. A cached autocast weight
                # would silently leave all later iterations on the initial policy.
                with torch.autocast("cuda", dtype=torch.bfloat16, cache_enabled=False):
                    for _ in range(3):
                        forward(self.x)
                    with torch.cuda.graph(self.graph, stream=self.stream):
                        self.y = forward(self.x)
            self.stream.synchronize()

        def bind():
            if cpus is not None:
                # OpenMP threads inherit this mask at their first parallel region.
                os.sched_setaffinity(0, cpus)

        self.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix=f"uaf-{index}", initializer=bind)
        self.capacity = 0

    def predict(self, src, dst):
        t = time.perf_counter()
        n = len(src)
        if self.capacity < n:
            self.inputs = torch.empty((n, 2249), pin_memory=True)
            self.outputs = torch.empty((n, 56), pin_memory=True)
            self.capacity = n
        np.copyto(self.inputs[:n].numpy(), src)
        # Samples never interact across batch rows. Ignore the padded tail.
        for pos in range(0, n, self.batch):
            size = min(self.batch, n - pos)
            self.x[:size].copy_(self.inputs[pos:pos+size], non_blocking=True)
            self.graph.replay()
            self.outputs[pos:pos+size].copy_(self.y[:size], non_blocking=True)
        self.stream.synchronize()
        np.copyto(dst, self.outputs[:n].numpy())
        self.seconds += time.perf_counter() - t
        self.rows += n

    @torch.no_grad()
    def run(self, source, blocks, branches, fn, threads, seeds, actions, selected, out):
        started = time.perf_counter()
        self.seconds, self.rows = 0., 0
        with torch.cuda.device(self.device), torch.cuda.stream(self.stream):
            if not self.shared and self.net is not source:
                self.net.load_state_dict(source.state_dict())
            self.stream.synchronize()
            ready = time.perf_counter()
            for rows, offset, size in blocks:
                n = len(actions[rows])
                block = np.empty((n, size, 4), dtype=np.int32)
                branches._call(fn, seeds[rows], actions[rows], size, selected[rows], offset, threads, block,
                               count=n, outputs=1, predict=self.predict)
                out[rows, offset:offset+size] = block
        return self.rows, self.seconds, time.perf_counter()-ready-self.seconds, ready-started


class RolloutPool:
    """Partition the repeat axis. Each block has exactly one writer."""

    def __init__(self, env, net, gpus, threads, batch, streams=1, *, fast=False, affinity=None):
        self.net = net
        self.threads = threads
        self.fn = env.native.uaf_paired4_parallel
        self.fn.restype = ct.c_char_p
        ints = ndpointer(np.int32, flags="C_CONTIGUOUS")
        self.fn.argtypes = [ct.c_int, ndpointer(np.uint64, flags="C_CONTIGUOUS"), ints, ct.c_int,
                            ints, ct.c_int, ct.c_int, _Predict, ints]
        self.gpus, self.streams = gpus, streams
        groups = cpu_sets(affinity, gpus)
        self.replicas = []
        self.workers = []
        for i in range(gpus):
            replica = None
            if fast:
                # Every graph on this GPU reads the same frozen policy. Keep
                # layer norms in FP32 and cast linear weights only on refresh.
                replica = copy.deepcopy(net).to(torch.device("cuda", i)).eval().requires_grad_(False)
                for module in replica.modules():
                    if isinstance(module, torch.nn.Linear):
                        module.bfloat16()
                self.replicas.append(replica)
            self.workers.extend(_Worker(net, i, batch, replica, groups[i]) for _ in range(streams))

    def close(self):
        for w in self.workers:
            w.executor.shutdown(wait=True)

    def simulate(self, branches, seeds, actions, selected, out, *, devices=None, grouped=False):
        if branches.models[0] is not self.net:
            raise ValueError("Rollout pool belongs to a different PPO model")
        started = time.perf_counter()
        torch.cuda.current_stream(0).synchronize()
        devices = self.gpus if devices is None else devices
        count = devices * self.streams
        if not 1 <= count <= len(self.workers):
            raise ValueError("Invalid number of rollout workers")
        if grouped:
            # Each row has its own seed and 32 paired draws. Split rows across
            # streams without changing the random stream or output order.
            if out.shape != (len(actions), 32, 4) or not len(actions):
                raise ValueError("Expected nonempty groups of 32 four-action rollouts")
            count = min(count, len(actions))
            chunks = ((len(actions) + 64*count - 1) // (64*count)) * count
            if self.replicas:
                # Early snapshots have longer continuations. Spread them evenly
                # across streams, pairing early and late rows to limit stragglers.
                turns = np.asarray([record[0] for record in branches.records])
                order = np.argsort(turns[selected], kind="stable")
                for start in range(count, len(order), 2 * count):
                    order[start:start+count] = order[start:start+count][::-1]
                portions = [np.array_split(order[i::count], chunks // count) for i in range(count)]
                blocks = [(rows, 0, 32) for wave in zip(*portions) for rows in wave]
            else:
                blocks = [(slice(i*len(actions)//chunks, (i+1)*len(actions)//chunks), 0, 32)
                          for i in range(chunks)]
        else:
            blocks = [(slice(None), offset, min(32, branches.repeats-offset))
                      for offset in range(0, branches.repeats, 32)]
            if count > len(blocks):
                raise ValueError("Need at least one repeat block per stream")
        if self.replicas:
            # All readers from the previous call have finished. Update once
            # per GPU in place so the captured addresses remain valid.
            state = self.net.state_dict()
            for i, replica in enumerate(self.replicas[:devices]):
                with torch.cuda.device(i):
                    replica.load_state_dict(state)
                    torch.cuda.current_stream().synchronize()
        ready = time.perf_counter()
        jobs = [w.executor.submit(w.run, self.net, blocks[i::count],
                                  branches, self.fn, self.threads, seeds, actions, selected, out)
                for i, w in enumerate(self.workers[:count])]
        # Even on failure, all readers must finish before another env.reset().
        wait(jobs)
        rows, prediction, simulation, refresh = zip(*(job.result() for job in jobs))
        elapsed = time.perf_counter() - started
        return dict(predicted_rows=sum(rows), rollout_seconds=elapsed,
                    gpu_count=devices, streams_per_gpu=self.streams, threads_per_stream=self.threads,
                    rollouts_per_second=out.size/elapsed,
                    mean_worker_prediction_seconds=sum(prediction)/count,
                    mean_worker_simulator_seconds=sum(simulation)/count,
                    mean_worker_refresh_seconds=sum(refresh)/count + (ready-started if self.replicas else 0.))
