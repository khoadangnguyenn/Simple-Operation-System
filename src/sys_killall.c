/*
 * Copyright (C) 2025 pdnguyen of HCMC University of Technology VNU-HCM
 */

/* Sierra release
 * Source Code License Grant: The authors hereby grant to Licensee
 * personal permission to use and modify the Licensed Source Code
 * for the sole purpose of studying while attending the course CO2018.
 */

 #include "common.h"
 #include "syscall.h"
 #include "stdio.h"
 #include "libmem.h"
 #include "string.h"
 #include "queue.h"
 #include "stdlib.h"
 
 #define NUM_LEVELS 3 // Number of levels in the multi-level queue
 
 int __sys_killall(struct pcb_t *caller, struct sc_regs* regs)
{
    char proc_name[100] = {0};  // Initialize to prevent garbage
    uint32_t data;
    uint32_t memrg = regs->a1;

    /* Get name of the target proc */
    int i = 0;
    while(i < 99) {  // Prevent buffer overflow
        libread(caller, memrg, i, &data);
        if(data == (uint32_t)-1) {
            proc_name[i] = '\0';
            break;
        }
        proc_name[i] = data;
        i++;
    }
    proc_name[99] = '\0';  // Ensure null termination

    printf("The procname retrieved from memregionid %d is \"%s\"\n", memrg, proc_name);

    /* Check if mlq_ready_queue exists */
    if (caller->mlq_ready_queue == NULL) {
        return 0;  // Nothing to do
    }

    /* Traverse the ready queue and terminate matching processes */
    struct queue_t *mlq_ready_queue = caller->mlq_ready_queue;
    for (int queue_level = 0; queue_level < NUM_LEVELS; queue_level++) {
        struct queue_t *queue = &mlq_ready_queue[queue_level];
        struct pcb_t *temp_list[100]; // Temporary array to store non-matching processes//
        int temp_count = 0;

        int orig_size = queue->size;
        for (int j = 0; j < orig_size; j++) {
            struct pcb_t *current_ready = dequeue(queue);
            if (current_ready == NULL) break;
            if (strcmp(current_ready->path, proc_name) == 0) {
                printf("Terminating process: %s (PID: %d)\n",
                       current_ready->path, current_ready->pid);
                free(current_ready);
            } else {
                temp_list[temp_count++] = current_ready;
            }
        }

        // Restore remaining processes
        for (int j = 0; j < temp_count; j++) {
            enqueue(queue, temp_list[j]);
        }
    }

    return 0;
}
 