// The types TypeScript checks .tsx markup against. Tags and their properties
// come from the DOM's own HTMLElementTagNameMap, events from its
// HTMLElementEventMap, and attributes keep their HTML names (`class`, `for`,
// `aria-label`), since the compiler writes them into a <template> as they are.

declare namespace JSX {
    // What render() returns: the component's root element (or, for a
    // <>fragment</>, the host it filled).
    type Element = HTMLElement

    // A component is a class with a render(), and its props are its `props`.
    interface ElementClass {
        render(): Element
    }
    interface ElementAttributesProperty {
        props: {}
    }
    // The markup between a component's tags is its `children` prop, which a
    // component that takes some declares as `children?: JSX.Children` and
    // shows with `{this.props.children}`.
    interface ElementChildrenAttribute {
        children: {}
    }
    type Children = unknown

    interface IntrinsicAttributes {
        // Which item of a list.map(...) an element or component is.
        key?: unknown
    }

    type IntrinsicElements = {
        [Tag in keyof HTMLElementTagNameMap]: Attributes<HTMLElementTagNameMap[Tag]>
    }

    type Value = string | number | boolean | null | undefined

    // The element's own properties that take a plain value (`value`,
    // `checked`, `hidden`, `title`, ...), less the ones named differently in HTML.
    type Properties<E> = {
        [K in keyof E as K extends "className" | "htmlFor" | "innerHTML" | "outerHTML" | "innerText"
            | "outerText" | "textContent" | "nodeValue" ? never
            : E[K] extends Value ? K : never]?: E[K] | null
    }

    // `onclick={(event, element) => ...}`: the event, and the element with
    // the handler on it. (`event.currentTarget` is the document, which
    // listens for every element.)
    type Handlers<E> = {
        [K in keyof HTMLElementEventMap as `on${K}`]?: (event: HTMLElementEventMap[K], element: E) => void
    }

    type Attributes<E> = Properties<E> & Handlers<E> & {
        // The field to put the element in: `ref={this.clock}`, with
        // `clock!: HTMLButtonElement`.
        ref?: E
        children?: unknown
        // Which item of a list.map(...) the element is.
        key?: unknown
        class?: string | null
        for?: string
        style?: string
        form?: string
        rel?: string
        role?: string
        // Soccer's: attributes whose DOM property is named differently, or
        // that have none.
        popovertarget?: string
        popovertargetaction?: "show" | "hide" | "toggle"
        maxlength?: number | string
        readonly?: boolean
        // The element's HTML, set as it is (runtime.ts).
        innerHTML?: string
        [data: `data-${string}`]: Value
        [aria: `aria-${string}`]: Value
    }
}
