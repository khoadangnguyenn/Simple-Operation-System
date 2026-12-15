# Simple-System-Assignment
```
The simulation of major components in a simple operating system.
```
```
Three major modules: scheduler, synchronization, mechanism
of memory allocation from virtual-to-physical memory.
• Scheduler
• Synchronization
• The operations of mem-allocation from virtual-to-physical
Besides, the design and implementation of Simple Operating System programming
interface via system call.
```
Command to run OS System
```
make clean
make all
./os
```

## Demo UI

A trace viewer for the simulator: an interactive Gantt chart per CPU (hover shows process, priority and time slots), a config picker, and the memory allocated per process. Every trace comes from a real `./os <config>` run, parsed by `demo-ui/trace.py`.

```bash
make OBJ=obj_mac                 # build ./os (the committed obj/ files are for another platform)
python3 demo-ui/trace.py         # run every config in input/, write demo-ui/traces/*.json
python3 demo-ui/serve.py         # open http://127.0.0.1:8000
```

Configs whose run fails (for example `os_1_singleCPU_mlq`, exit code 1) are listed as failed and not shown. Thread timing makes the exact trace differ a little from run to run.
